// E2E: Prospect feature — the "no cold calling" candidate-pipeline channel.
// Self-contained: creates a session for an existing recruiter, boots the
// production server, then runs the full funnel + guardrails, then cleans up.
import { PrismaClient } from '@prisma/client'
import { randomBytes } from 'crypto'
import { spawn } from 'child_process'

const DB_URL = 'postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
const PORT = 3118
const BASE = `http://127.0.0.1:${PORT}`

const prisma = new PrismaClient()
let server = null
let sessionToken = null
let created = [] // prospect ids to clean up

let passed = 0, failed = 0
function check(label, cond, detail) {
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${label}${detail ? '  [' + detail + ']' : ''}`)
  if (cond) passed++; else { failed++; process.exitCode = 1 }
}

async function waitForServer(timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${BASE}/api/auth/me`)
      if (r.status === 401 || r.ok) return true
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  return false
}

const auth = { cookie: () => ({ cookie: `rt_session=${sessionToken}` }) }

async function apiFetch(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, { ...opts, headers: { ...(opts.headers ?? {}), ...(opts.noAuth ? {} : auth.cookie()), ...(opts.json ? { 'content-type': 'application/json' } : {}) } })
  const body = await res.json().catch(() => ({}))
  return { status: res.status, body }
}

try {
  // 1. session for an existing recruiter account
  const user = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })
  if (!user) throw new Error('recruiter test user not found')
  sessionToken = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: sessionToken, userId: user.id, expiresAt: new Date(Date.now() + 3600_000) } })

  // 2. boot server
  server = spawn('npx', ['next', 'start', '-p', String(PORT)], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: DB_URL, NODE_ENV: 'production' },
    stdio: 'ignore',
  })
  if (!(await waitForServer())) throw new Error('server did not start')

  // 3. create WITHOUT remarks → 400 (internal remarks required)
  const bad = await apiFetch('/api/prospects', { method: 'POST', json: true, body: JSON.stringify({ candidateName: 'No Remarks' }) })
  check('create without remarks rejected 400', bad.status === 400, `status=${bad.status}`)

  // 4. create properly → token
  const created_res = await apiFetch('/api/prospects', {
    method: 'POST', json: true,
    body: JSON.stringify({
      candidateName: 'Jordan Miles',
      candidateEmail: 'jordan@example.com',
      candidatePhone: '(555) 555-5555',
      interest: 'ICU RN travel contracts',
      remarks: 'Met through LinkedIn. Looking for ICU travel opportunities in 2 months. Do not call during shifts.',
    }),
  })
  check('create prospect 200', created_res.status === 200, `status=${created_res.status}`)
  const pid = created_res.body?.prospect?.id
  const ptoken = created_res.body?.prospect?.token
  check('create returns id + token', !!pid && !!ptoken)
  created.push(pid)

  // 5. list shows it (status created)
  const list1 = await apiFetch('/api/prospects')
  const row1 = list1.body?.prospects?.find((p) => p.id === pid)
  check('list shows new prospect, status created', row1?.status === 'created', `status=${row1?.status}`)

  // 6. public GET marks viewed + hides internals
  const pub1 = await apiFetch(`/api/public/prospect/${ptoken}`, { noAuth: true })
  check('public GET 200 with company', pub1.status === 200 && !!pub1.body?.prospect?.company, `company=${pub1.body?.prospect?.company}`)
  check('public GET hides remarks/label', !('remarks' in (pub1.body?.prospect ?? {})) && !('label' in (pub1.body?.prospect ?? {})))
  const list2 = await apiFetch('/api/prospects')
  const row2 = list2.body?.prospects?.find((p) => p.id === pid)
  check('status auto-advanced to viewed', row2?.status === 'viewed', `status=${row2?.status}`)

  // 7. public GET bogus token → 404
  const pub404 = await apiFetch('/api/public/prospect/doesnotexist123', { noAuth: true })
  check('bogus token 404', pub404.status === 404)

  // 8. unauthorized list → 401
  const unauth = await fetch(`${BASE}/api/prospects`)
  check('prospect list without auth 401', unauth.status === 401)

  // 9. submit the nurse example (2-week cycle: A = nights M/T/F, B = days T/S/S)
  const weekA = { shift: 'night', window: '7p–7a', days: ['work_night', 'work_night', 'available', 'available', 'work_night', 'available', 'available'] }
  const weekB = { shift: 'day', window: '7a–7p', days: ['available', 'work_day', 'available', 'available', 'available', 'work_day', 'work_day'] }
  const submitBody = {
    firstName: 'Jordan', lastName: 'Miles',
    phone: '(555) 555-5555', email: 'jordan@example.com',
    bestTimeToConnect: 'Weekdays after 3pm', timeZone: 'Eastern',
    jobTitles: 'RN', specialty: 'ICU', experienceYears: 5,
    employmentTypes: ['Travel', 'Contract'], workBasis: 'full_time', shifts: ['Night', 'Day'],
    payType: 'weekly', minPay: 2400, desiredPay: 2800, payFrequency: 'weekly', payNegotiable: false,
    travelPreference: 'travel',
    locations: [
      { city: 'Atlanta', state: 'GA', radiusMiles: 100 },
      { city: 'White Plains', state: 'NY', radiusMiles: 50 },
    ],
    availability: { mode: 'cycle', cycleWeeks: 2, weeks: [weekA, weekB], openToExtraShifts: true },
    startDate: '2026-12-15',
    notes: 'Level 1 trauma experience preferred.',
    consent: true,
  }
  const sub1 = await apiFetch(`/api/public/prospect/${ptoken}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify(submitBody) })
  check('submit 200', sub1.status === 200, `status=${sub1.status} err=${sub1.body?.error}`)

  // 10. list reflects submission + full data
  const list3 = await apiFetch('/api/prospects')
  const row3 = list3.body?.prospects?.find((p) => p.id === pid)
  check('status submitted after submit', row3?.status === 'submitted')
  check('candidate name saved', row3?.candidateName === 'Jordan Miles', `got ${row3?.candidateName}`)
  check('full profile data stored (2 locations, 2-week cycle)', row3?.data?.locations?.length === 2 && row3?.data?.availability?.weeks?.length === 2 && row3?.data?.availability?.weeks?.[0]?.days?.[0] === 'work_night')

  // 11. re-submit → 409
  const sub2 = await apiFetch(`/api/public/prospect/${ptoken}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify(submitBody) })
  check('re-submit blocked 409', sub2.status === 409, `status=${sub2.status}`)

  // 12. submit missing consent → 400 (on a fresh prospect)
  const p2 = await apiFetch('/api/prospects', { method: 'POST', json: true, body: JSON.stringify({ candidateName: 'No Consent', remarks: 'testing consent guardrail' }) })
  created.push(p2.body?.prospect?.id)
  const subNoConsent = await apiFetch(`/api/public/prospect/${p2.body.prospect.token}/submit`, {
    noAuth: true, method: 'POST', json: true,
    body: JSON.stringify({ ...submitBody, consent: false }),
  })
  check('submit without consent 400', subNoConsent.status === 400, `status=${subNoConsent.status}`)

  // 13. submit with no contact method → 400
  const subNoContact = await apiFetch(`/api/public/prospect/${p2.body.prospect.token}/submit`, {
    noAuth: true, method: 'POST', json: true,
    body: JSON.stringify({ ...submitBody, phone: undefined, email: undefined }),
  })
  check('submit without phone/email 400', subNoContact.status === 400, `status=${subNoContact.status}`)

  // 14. resume upload: wrong type → 415, good PDF → ok, download round-trip
  const fdBad = new FormData()
  fdBad.append('resume', new Blob([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], { type: 'application/x-msdownload' }), 'virus.exe')
  const resBad = await fetch(`${BASE}/api/public/prospect/${ptoken}/resume`, { method: 'POST', body: fdBad })
  check('resume wrong type 415', resBad.status === 415, `status=${resBad.status}`)

  const pdfBytes = new Uint8Array(2048)
  pdfBytes[0] = 0x25; pdfBytes[1] = 0x50; pdfBytes[2] = 0x44; pdfBytes[3] = 0x46 // %PDF
  const fd = new FormData()
  fd.append('resume', new Blob([pdfBytes], { type: 'application/pdf' }), 'jordan-miles-resume.pdf')
  const resUp = await fetch(`${BASE}/api/public/prospect/${ptoken}/resume`, { method: 'POST', body: fd })
  check('resume upload 200', resUp.status === 200, `status=${resUp.status}`)

  const resDl = await fetch(`${BASE}/api/prospects/${pid}/resume`, { headers: { cookie: `rt_session=${sessionToken}` } })
  check('resume download 200 with pdf type', resDl.status === 200 && (resDl.headers.get('content-type') ?? '').includes('pdf'))
  check('resume download disposition', (resDl.headers.get('content-disposition') ?? '').includes('jordan-miles-resume.pdf'))
  const dlBytes = new Uint8Array(await resDl.arrayBuffer())
  check('resume round-trip bytes match', dlBytes.length === 2048 && dlBytes[0] === 0x25 && dlBytes[1] === 0x50)

  const dlUnauth = await fetch(`${BASE}/api/prospects/${pid}/resume`)
  check('resume download without auth 401', dlUnauth.status === 401)

  // 15. PATCH contacted; PATCH back to created is ignored (no regress)
  await apiFetch(`/api/prospects/${pid}`, { method: 'PATCH', json: true, body: JSON.stringify({ status: 'contacted' }) })
  const list4 = await apiFetch('/api/prospects')
  const row4 = list4.body?.prospects?.find((p) => p.id === pid)
  check('patch contacted works', row4?.status === 'contacted' && row4?.hasResume === true)

  await apiFetch(`/api/prospects/${pid}`, { method: 'PATCH', json: true, body: JSON.stringify({ status: 'created' }) })
  const list5 = await apiFetch('/api/prospects')
  const row5 = list5.body?.prospects?.find((p) => p.id === pid)
  check('status regression blocked (stays contacted)', row5?.status === 'contacted', `got ${row5?.status}`)

  // 16. delete → gone
  const del = await apiFetch(`/api/prospects/${pid}`, { method: 'DELETE' })
  check('delete 200', del.status === 200)
  const list6 = await apiFetch('/api/prospects')
  check('deleted prospect gone from list', !list6.body?.prospects?.some((p) => p.id === pid))

  console.log(`\n${passed} passed, ${failed} failed`)
} catch (e) {
  console.error('SCRIPT ERROR:', e.message)
  process.exitCode = 1
} finally {
  if (server) server.kill('SIGKILL')
  try { if (created.length) await prisma.prospect.deleteMany({ where: { id: { in: created } } }) } catch {}
  try { if (sessionToken) await prisma.session.deleteMany({ where: { token: sessionToken } }) } catch {}
  await prisma.$disconnect()
}
