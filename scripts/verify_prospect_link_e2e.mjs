// E2E: Prospect ONE-LINK model — recruiter has a single reusable share link;
// every candidate who opens it submits separately and lands as their own row.
// Also covers: quick-form-only submission (conversion path), manual add,
// resume round-trip, legacy per-candidate link fallback, regenerate, auth.
import { PrismaClient } from '@prisma/client'
import { randomBytes } from 'crypto'
import { spawn } from 'child_process'

const DB_URL = 'postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
const PORT = 3119
const BASE = `http://127.0.0.1:${PORT}`

const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } })
let server = null
let sessionToken = null
let prospectIds = [] // created candidate ids to clean up
let legacyId = null
const preLinkIds = new Set() // links that existed before the test — never touch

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
  // 0. recruiter + session
  const user = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })
  if (!user) throw new Error('recruiter test user not found')
  sessionToken = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: sessionToken, userId: user.id, expiresAt: new Date(Date.now() + 3600_000) } })
  const uid = user.id

  // snapshot links that already exist — never delete them in cleanup
  const existing = await prisma.prospectLink.findMany({ where: { userId: uid }, select: { id: true } })
  existing.forEach((l) => preLinkIds.add(l.id))

  // boot server
  server = spawn('npx', ['next', 'start', '-p', String(PORT)], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: DB_URL, NODE_ENV: 'production' },
    stdio: 'ignore',
  })
  if (!(await waitForServer())) throw new Error('server did not start')

  // ─── 1. the one shared link ────────────────────────────────────────
  const l1 = await apiFetch('/api/prospects/link')
  check('GET link auto-creates 200', l1.status === 200 && !!l1.body?.link?.token, `status=${l1.status}`)
  const linkToken1 = l1.body?.link?.token
  const l1b = await apiFetch('/api/prospects/link')
  check('GET link idempotent (same token)', l1b.body?.link?.token === linkToken1, `${linkToken1?.slice(0, 8)}…`)
  const unauthLink = await fetch(`${BASE}/api/prospects/link`)
  check('GET link without auth 401', unauthLink.status === 401)

  // ─── 2. public form open ──────────────────────────────────────────
  const pub1 = await apiFetch(`/api/public/prospect/${linkToken1}`, { noAuth: true })
  check('public GET link-mode 200, mode=link', pub1.status === 200 && pub1.body?.prospect?.mode === 'link', `mode=${pub1.body?.prospect?.mode}`)
  check('public GET hides remarks/label/linkId', !('remarks' in (pub1.body?.prospect ?? {})) && !('label' in (pub1.body?.prospect ?? {})))
  check('public GET has company', !!pub1.body?.prospect?.company, `company=${pub1.body?.prospect?.company}`)
  const bogus = await apiFetch('/api/public/prospect/doesnotexist123', { noAuth: true })
  check('bogus token 404', bogus.status === 404)

  // ─── 3. quick-form-only submit (the conversion path) ───────────────
  const quickA = { firstName: 'Alicia', lastName: 'Vance', phone: '(555) 123-4567', jobTitles: 'RN', consent: true }
  const subA = await apiFetch(`/api/public/prospect/${linkToken1}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify(quickA) })
  check('quick-only submit 200 (no advanced fields needed)', subA.status === 200, `status=${subA.status} err=${subA.body?.error}`)
  check('submit returns per-candidate resume token', !!subA.body?.token)
  const tA = subA.body?.token

  // ─── 4. full submit — second candidate, same link ─────────────────
  const weekA = { shift: 'night', window: '7p–7a', days: ['work_night', 'work_night', 'available', 'available', 'work_night', 'available', 'available'] }
  const weekB = { shift: 'day', window: '7a–7p', days: ['available', 'work_day', 'available', 'available', 'available', 'work_day', 'work_day'] }
  const fullB = {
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
  const subB = await apiFetch(`/api/public/prospect/${linkToken1}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify(fullB) })
  check('full submit 200 on the SAME link (separate row)', subB.status === 200, `status=${subB.status} err=${subB.body?.error}`)

  // ─── 5. both candidates in the list, own rows, source=link ────────
  const list1 = await apiFetch('/api/prospects')
  const rowA = list1.body?.prospects?.find((p) => p.candidateName === 'Alicia Vance')
  const rowB = list1.body?.prospects?.find((p) => p.candidateName === 'Jordan Miles')
  check('both candidates listed as separate rows', !!rowA && !!rowB)
  if (rowA) prospectIds.push(rowA.id)
  if (rowB) prospectIds.push(rowB.id)
  check('candidates status submitted + source link', rowA?.status === 'submitted' && rowA?.source === 'link' && rowB?.status === 'submitted' && rowB?.source === 'link', `A=${rowA?.status}/${rowA?.source} B=${rowB?.status}/${rowB?.source}`)
  check('quick submit stores role but no noise', rowA?.data?.jobTitles === 'RN' && rowA?.data?.availability == null, `jobTitles=${rowA?.data?.jobTitles}`)
  check('full submit stores everything (2 locs, 2-week cycle)', rowB?.data?.locations?.length === 2 && rowB?.data?.availability?.weeks?.length === 2 && rowB?.data?.availability?.weeks?.[0]?.days?.[0] === 'work_night')
  check('candidate contact saved', rowA?.candidatePhone === '(555) 123-4567' && rowB?.candidateEmail === 'jordan@example.com')

  // ─── 6. link stats: opens + submissions ───────────────────────────
  const pub2 = await apiFetch(`/api/public/prospect/${linkToken1}`, { noAuth: true })
  check('second open of the link 200', pub2.status === 200)
  const l2 = await apiFetch('/api/prospects/link')
  check('link stats track submissions', l2.body?.link?.submissions === 2, `submissions=${l2.body?.link?.submissions}`)
  check('link stats track opens', l2.body?.link?.views === 2, `views=${l2.body?.link?.views}`)

  // ─── 7. validation guardrails on the public form ──────────────────
  const noConsent = await apiFetch(`/api/public/prospect/${linkToken1}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify({ ...quickA, firstName: 'No', consent: false }) })
  check('submit without consent 400', noConsent.status === 400, `status=${noConsent.status}`)
  const noContact = await apiFetch(`/api/public/prospect/${linkToken1}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify({ firstName: 'No', lastName: 'Contact', consent: true }) })
  check('submit without phone/email 400', noContact.status === 400, `status=${noContact.status}`)
  const noName = await apiFetch(`/api/public/prospect/${linkToken1}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify({ lastName: 'Only', phone: '555', consent: true }) })
  check('submit without first name 400', noName.status === 400, `status=${noName.status}`)

  // ─── 8. resume round-trip via the per-submission token ───────────
  const fdBad = new FormData()
  fdBad.append('resume', new Blob([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], { type: 'application/x-msdownload' }), 'virus.exe')
  const resBad = await fetch(`${BASE}/api/public/prospect/${tA}/resume`, { method: 'POST', body: fdBad })
  check('resume wrong type 415', resBad.status === 415, `status=${resBad.status}`)

  const pdfBytes = new Uint8Array(2048)
  pdfBytes[0] = 0x25; pdfBytes[1] = 0x50; pdfBytes[2] = 0x44; pdfBytes[3] = 0x46 // %PDF
  const fd = new FormData()
  fd.append('resume', new Blob([pdfBytes], { type: 'application/pdf' }), 'alicia-vance-resume.pdf')
  const resUp = await fetch(`${BASE}/api/public/prospect/${tA}/resume`, { method: 'POST', body: fd })
  check('resume upload 200', resUp.status === 200, `status=${resUp.status}`)

  const resDl = await fetch(`${BASE}/api/prospects/${rowA?.id}/resume`, { headers: { cookie: `rt_session=${sessionToken}` } })
  check('resume download 200 with pdf type', resDl.status === 200 && (resDl.headers.get('content-type') ?? '').includes('pdf'))
  const dlBytes = new Uint8Array(await resDl.arrayBuffer())
  check('resume round-trip bytes match', dlBytes.length === 2048 && dlBytes[0] === 0x25 && dlBytes[1] === 0x50)
  const dlUnauth = await fetch(`${BASE}/api/prospects/${rowA?.id}/resume`)
  check('resume download without auth 401', dlUnauth.status === 401)

  // ─── 9. manual add ────────────────────────────────────────────────
  const manual = await apiFetch('/api/prospects', {
    method: 'POST', json: true,
    body: JSON.stringify({
      name: 'Priya Menon',
      phone: '(555) 987-6543',
      interest: 'Med-Surg contracts',
      remarks: 'Met at AORN conference. Follow up in January.',
      data: { jobTitles: 'LPN', specialty: 'Med-Surg', experienceYears: 8, employmentTypes: ['Contract'], shifts: ['Day'], minPay: 1450, payType: 'weekly', locations: [{ city: 'Tampa', state: 'FL', radiusMiles: 60 }] },
    }),
  })
  check('manual add 200', manual.status === 200, `status=${manual.status} err=${manual.body?.error}`)
  const list2 = await apiFetch('/api/prospects')
  const rowM = list2.body?.prospects?.find((p) => p.candidateName === 'Priya Menon')
  if (rowM) prospectIds.push(rowM.id)
  check('manual candidate listed, source=manual, status submitted', rowM?.source === 'manual' && rowM?.status === 'submitted', `${rowM?.source}/${rowM?.status}`)
  check('manual candidate carries data + name split', rowM?.data?.specialty === 'Med-Surg' && rowM?.data?.firstName === 'Priya' && rowM?.data?.lastName === 'Menon')
  const manualNoContact = await apiFetch('/api/prospects', { method: 'POST', json: true, body: JSON.stringify({ name: 'No Contact' }) })
  check('manual add without phone/email 400', manualNoContact.status === 400, `status=${manualNoContact.status}`)
  const unauthAdd = await fetch(`${BASE}/api/prospects`, { method: 'POST', body: '{}' })
  check('manual add without auth 401', unauthAdd.status === 401)

  // ─── 10. legacy per-candidate link still works ────────────────────
  const legacy = await prisma.prospect.create({
    data: { userId: uid, remarks: 'legacy link test', interest: 'ICU RN', label: 'Legacy Test' },
  })
  legacyId = legacy.id
  const pubLegacy = await apiFetch(`/api/public/prospect/${legacy.token}`, { noAuth: true })
  check('legacy link resolves (mode=prospect)', pubLegacy.status === 200 && pubLegacy.body?.prospect?.mode === 'prospect' && pubLegacy.body?.prospect?.alreadySubmitted === false)
  check('legacy link hides remarks', !('remarks' in (pubLegacy.body?.prospect ?? {})))
  const subLegacy = await apiFetch(`/api/public/prospect/${legacy.token}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify({ ...quickA, firstName: 'Lena', lastName: 'Okafor' }) })
  check('legacy link submit 200 (updates own row)', subLegacy.status === 200)
  const subLegacy2 = await apiFetch(`/api/public/prospect/${legacy.token}/submit`, { noAuth: true, method: 'POST', json: true, body: JSON.stringify({ ...quickA, firstName: 'Lena', lastName: 'Okafor' }) })
  check('legacy link re-submit blocked 409', subLegacy2.status === 409, `status=${subLegacy2.status}`)

  // ─── 11. pipeline PATCH + no-regression ───────────────────────────
  if (rowA) {
    await apiFetch(`/api/prospects/${rowA.id}`, { method: 'PATCH', json: true, body: JSON.stringify({ status: 'contacted' }) })
    const list3 = await apiFetch('/api/prospects')
    const rowA2 = list3.body?.prospects?.find((p) => p.id === rowA.id)
    check('patch contacted works, hasResume true', rowA2?.status === 'contacted' && rowA2?.hasResume === true)
    await apiFetch(`/api/prospects/${rowA.id}`, { method: 'PATCH', json: true, body: JSON.stringify({ status: 'created' }) })
    const list4 = await apiFetch('/api/prospects')
    const rowA3 = list4.body?.prospects?.find((p) => p.id === rowA.id)
    check('status regression blocked', rowA3?.status === 'contacted', `got ${rowA3?.status}`)
  }

  // ─── 12. regenerate the link ──────────────────────────────────────
  const regen = await apiFetch('/api/prospects/link', { method: 'POST', json: true, body: JSON.stringify({ confirm: true }) })
  check('regenerate 200 with fresh token', regen.status === 200 && regen.body?.link?.token && regen.body?.link?.token !== linkToken1)
  const pubOld = await apiFetch(`/api/public/prospect/${linkToken1}`, { noAuth: true })
  check('old link dead after regenerate 404', pubOld.status === 404, `status=${pubOld.status}`)
  const pubNew = await apiFetch(`/api/public/prospect/${regen.body?.link?.token}`, { noAuth: true })
  check('new link live 200', pubNew.status === 200 && pubNew.body?.prospect?.mode === 'link')
  const regenNoConfirm = await apiFetch('/api/prospects/link', { method: 'POST', json: true, body: JSON.stringify({}) })
  check('regenerate without confirm 400', regenNoConfirm.status === 400, `status=${regenNoConfirm.status}`)
  check('candidates survive regenerate', (await apiFetch('/api/prospects')).body?.prospects?.some((p) => p.id === rowB?.id))

  console.log(`\n${passed} passed, ${failed} failed`)
} catch (e) {
  console.error('SCRIPT ERROR:', e.message)
  process.exitCode = 1
} finally {
  if (server) server.kill('SIGKILL')
  try { if (prospectIds.length) await prisma.prospect.deleteMany({ where: { id: { in: prospectIds } } }) } catch {}
  try { if (legacyId) await prisma.prospect.delete({ where: { id: legacyId } }) } catch {}
  // remove links created during the test; keep anything that existed before
  try {
    const uid = (await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } }))?.id
    if (uid) {
      const now = await prisma.prospectLink.findMany({ where: { userId: uid }, select: { id: true } })
      const created = now.map((l) => l.id).filter((id) => !preLinkIds.has(id))
      if (created.length) await prisma.prospectLink.deleteMany({ where: { id: { in: created } } })
    }
  } catch {}
  try { if (sessionToken) await prisma.session.deleteMany({ where: { token: sessionToken } }) } catch {}
  await prisma.$disconnect()
}
