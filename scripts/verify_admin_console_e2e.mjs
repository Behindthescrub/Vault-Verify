// E2E: Superadmin console power-up — session kill switch (idle auto-logout,
// configurable), online tracking + force logout, and the master candidate
// data ("farming") view aggregating checklists + prospects across recruiters
// with source-of-entry tags. Recruiters only ever see their own rows.
import { PrismaClient } from '@prisma/client'
import { randomBytes } from 'crypto'
import { spawn } from 'child_process'

const DB_URL = 'postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
const PORT = 3121
const BASE = `http://127.0.0.1:${PORT}`

const prisma = new PrismaClient({ datasources: { db: { url: DB_URL } } })
let server = null
let adminSession = null
let recruiterSession = null
let staleSession = null
let createdChecklists = []
let createdProspects = []
let createdLinkId = null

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
      if (r.status === 200 || r.status === 401) return true
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 500))
  }
  return false
}

async function apiFetch(path, opts = {}) {
  const headers = { ...(opts.headers ?? {}), ...(opts.noAuth ? {} : { cookie: opts.asAdmin ? `rt_session=${adminSession}` : `rt_session=${recruiterSession}` }), ...(opts.json ? { 'content-type': 'application/json' } : {}) }
  const res = await fetch(`${BASE}${path}`, { ...opts, headers })
  const body = await res.json().catch(() => ({}))
  return { status: res.status, body }
}

try {
  // 0. accounts + sessions
  const admin = await prisma.user.findFirst({ where: { email: 'shaswatpandey0047@gmail.com' } })
  const david = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })
  if (!admin || !david) throw new Error('test users not found')

  adminSession = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: adminSession, userId: admin.id, expiresAt: new Date(Date.now() + 3600_000) } })
  recruiterSession = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: recruiterSession, userId: david.id, expiresAt: new Date(Date.now() + 3600_000) } })

  // boot server
  server = spawn('npx', ['next', 'start', '-p', String(PORT)], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: DB_URL, NODE_ENV: 'production' },
    stdio: 'ignore',
  })
  if (!(await waitForServer())) throw new Error('server did not start')

  // ─── 1. Kill switch: idle auto-logout ────────────────────────────
  const set1 = await apiFetch('/api/admin/settings', { asAdmin: true, method: 'PUT', json: true, body: JSON.stringify({ idleTimeoutHours: 1 }) })
  check('admin sets idle timeout 1h', set1.status === 200 && set1.body?.settings?.idleTimeoutHours === 1)
  const setBad = await apiFetch('/api/admin/settings', { asAdmin: true, method: 'PUT', json: true, body: JSON.stringify({ idleTimeoutHours: 99 }) })
  check('idle timeout 99 rejected (max 24)', setBad.status === 400, `status=${setBad.status}`)

  // session idle for 3h → killed on next request
  staleSession = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: staleSession, userId: david.id, expiresAt: new Date(Date.now() + 3600_000), lastActivityAt: new Date(Date.now() - 3 * 3600_000) } })
  const staleRes = await fetch(`${BASE}/api/auth/me`, { headers: { cookie: `rt_session=${staleSession}` } })
  const staleBody = await staleRes.json().catch(() => ({}))
  check('idle session (3h) auto-logged-out', staleBody?.user == null)
  const staleRow = await prisma.session.findUnique({ where: { token: staleSession } })
  check('idle session deleted from DB', staleRow == null)

  // fresh session works + online tracking kicks in
  const me1 = await apiFetch('/api/auth/me')
  check('fresh recruiter session works', me1.status === 200 && me1.body?.user?.email === 'david@medstalent.com')

  // kill switch OFF (0) → the same stale session survives
  await apiFetch('/api/admin/settings', { asAdmin: true, method: 'PUT', json: true, body: JSON.stringify({ idleTimeoutHours: 0 }) })
  const stale2 = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: stale2, userId: david.id, expiresAt: new Date(Date.now() + 3600_000), lastActivityAt: new Date(Date.now() - 3 * 3600_000) } })
  const offRes = await fetch(`${BASE}/api/auth/me`, { headers: { cookie: `rt_session=${stale2}` } })
  const offBody = await offRes.json().catch(() => ({}))
  check('kill switch off → stale session survives', offBody?.user != null)
  await apiFetch('/api/admin/settings', { asAdmin: true, method: 'PUT', json: true, body: JSON.stringify({ idleTimeoutHours: 2 }) })
  await prisma.session.deleteMany({ where: { token: stale2 } })

  // ─── 2. Online status in the admin users list ────────────────────
  await apiFetch('/api/auth/me') // recruiter activity
  const users1 = await apiFetch('/api/admin/users', { asAdmin: true })
  const davidRow = users1.body?.users?.find((u) => u.email === 'david@medstalent.com')
  check('admin users list shows recruiter online', users1.status === 200 && davidRow?.online === true, `online=${davidRow?.online}`)
  check('users list shows last online + candidate count', davidRow?.lastSeenAt != null && typeof davidRow?.prospectCount === 'number')
  const usersNoAuth = await apiFetch('/api/admin/users', { noAuth: true })
  check('admin users without auth 403', usersNoAuth.status === 403)

  // ─── 3. Force logout — the manual kill switch ────────────────────
  const fl = await apiFetch('/api/admin/users/force-logout', { asAdmin: true, method: 'POST', json: true, body: JSON.stringify({ userId: david.id }) })
  check('force logout 200', fl.status === 200 && fl.body?.deletedSessions >= 1, `deleted=${fl.body?.deletedSessions}`)
  const dead = await apiFetch('/api/prospects')
  check('recruiter request after force logout 401', dead.status === 401, `status=${dead.status}`)
  const flNoAuth = await fetch(`${BASE}/api/admin/users/force-logout`, { method: 'POST', body: '{}' })
  check('force logout without auth 403', flNoAuth.status === 403)

  // re-login (new session) for the farming part
  recruiterSession = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: recruiterSession, userId: david.id, expiresAt: new Date(Date.now() + 3600_000) } })

  // deterministic online-tracking check: a session with activity >60s ago
  // triggers the throttled touch on the next request
  recruiterSession = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: recruiterSession, userId: david.id, expiresAt: new Date(Date.now() + 3600_000), lastActivityAt: new Date(Date.now() - 120_000) } })
  const touchRes = await apiFetch('/api/auth/me')
  check('touch request works', touchRes.status === 200)
  await new Promise((r) => setTimeout(r, 300))
  const davidTouched = await prisma.user.findUnique({ where: { id: david.id } })
  check('lastSeenAt tracked on activity', !!davidTouched?.lastSeenAt && Date.now() - davidTouched.lastSeenAt.getTime() < 10_000, new Date(davidTouched.lastSeenAt).toISOString())

  // ─── 4. Master data — checklists side ────────────────────────────
  const tplRes = await apiFetch('/api/templates')
  const tpl = tplRes.body?.templates?.find((t) => /RN/i.test(t.jobTitle ?? '')) ?? tplRes.body?.templates?.[0]
  check('template loaded for checklist', !!tpl, tpl?.jobTitle)

  const items = [{ category: 'Core', skills: [
    { name: 'CSK-A Assessment', questionType: 'rating_1_4', hasNaOption: false },
    { name: 'CSK-B Care Planning', questionType: 'rating_1_4', hasNaOption: false },
  ] }]

  // manual-entry checklist (recruiter fills for the candidate)
  const c1 = await apiFetch('/api/checklists', {
    method: 'POST', json: true,
    body: JSON.stringify({
      title: 'Farm manual test', templateId: tpl.id,
      candidateName: 'Marta Farmer', candidateEmail: 'marta@example.com', candidatePhone: '(555) 111-2222',
      items,
    }),
  })
  check('checklist with phone created', c1.status === 200, `status=${c1.status} err=${c1.body?.error}`)
  const c1id = c1.body?.checklist?.id
  createdChecklists.push(c1id)
  const mr = await apiFetch(`/api/checklists/${c1id}/responses`, {
    method: 'POST', json: true,
    body: JSON.stringify({
      ratings: { 'CSK-A Assessment': 4, 'CSK-B Care Planning': 3 },
      lastPerformed: { 'CSK-A Assessment': '3m', 'CSK-B Care Planning': '6m' },
      additional: { experienceYears: 7 },
      candidateName: 'Marta Farmer', signedName: 'Marta Farmer', printedName: 'Marta Farmer',
    }),
  })
  check('manual response saved (checklist completed)', mr.status === 200, `status=${mr.status} err=${mr.body?.error}`)

  // candidate-link checklist (candidate fills it, phone captured on submit)
  const c2 = await apiFetch('/api/checklists', {
    method: 'POST', json: true,
    body: JSON.stringify({ title: 'Farm link test', templateId: tpl.id, items }),
  })
  createdChecklists.push(c2.body?.checklist?.id)
  const c2detail = await apiFetch(`/api/checklists/${c2.body.checklist.id}`)
  const c2token = c2detail.body?.checklist?.token
  const pub = await fetch(`${BASE}/api/public/checklist/${c2token}`)
  const pubBody = await pub.json()
  check('public checklist view serves fields', pub.status === 200 && Array.isArray(pubBody.checklist?.items))
  const sub = await fetch(`${BASE}/api/public/checklist/${c2token}/submit`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ratings: { 'CSK-A Assessment': 4, 'CSK-B Care Planning': 2 },
      lastPerformed: { 'CSK-A Assessment': '3m', 'CSK-B Care Planning': '6m+' },
      additional: {
        experienceYears: 4,
        answers: {
          float_units: 'yes', night_shifts: 'no', ehr_experience: 'yes', travel_assignments: 'yes',
          ehr_systems: 'epic', extra_notes: 'farm test',
        },
      },
      candidateName: 'Lino Chavez', candidateEmail: 'lino@example.com', candidatePhone: '(555) 333-4444',
      signedName: 'Lino Chavez', printedName: 'Lino Chavez',
    }),
  })
  check('public checklist submit with phone 200', sub.status === 200, `status=${sub.status}`)

  // ─── 5. Master data — prospects side ─────────────────────────────
  const linkRes = await apiFetch('/api/prospects/link')
  createdLinkId = linkRes.body?.link?.id
  const linkToken = linkRes.body?.link?.token
  const psub = await fetch(`${BASE}/api/public/prospect/${linkToken}/submit`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      firstName: 'Nadia', lastName: 'Okoye', phone: '(555) 777-8888', jobTitles: 'RN', specialty: 'ER',
      minPay: 2400, payType: 'weekly', payFrequency: 'weekly',
      locations: [{ city: 'Dallas', state: 'TX', radiusMiles: 80 }],
      consent: true,
    }),
  })
  const psubBody = await psub.json().catch(() => ({}))
  check('prospect via shared link 200', psub.status === 200)
  // capture the prospect id + attach a resume (resume must be downloadable by the superadmin)
  const list0 = await apiFetch('/api/prospects')
  const nadia = list0.body?.prospects?.find((p) => p.candidateName === 'Nadia Okoye')
  if (nadia) createdProspects.push(nadia.id)
  const pdf = new Uint8Array(1024); pdf[0] = 0x25; pdf[1] = 0x50
  const fd = new FormData()
  fd.append('resume', new Blob([pdf], { type: 'application/pdf' }), 'nadia-okoye.pdf')
  await fetch(`${BASE}/api/public/prospect/${psubBody.token}/resume`, { method: 'POST', body: fd })

  const manual = await apiFetch('/api/prospects', {
    method: 'POST', json: true,
    body: JSON.stringify({ name: 'Rex Talbot', phone: '(555) 999-0000', data: { jobTitles: 'LPN', specialty: 'Telemetry', minPay: 1500, payType: 'weekly' } }),
  })
  check('manual prospect 200', manual.status === 200, `status=${manual.status} err=${manual.body?.error}`)
  const list1 = await apiFetch('/api/prospects')
  const rex = list1.body?.prospects?.find((p) => p.candidateName === 'Rex Talbot')
  if (rex) createdProspects.push(rex.id)

  // ─── 6. Superadmin master data view ──────────────────────────────
  const cand = await apiFetch('/api/admin/candidates', { asAdmin: true })
  check('admin candidates 200 + stats', cand.status === 200 && cand.body?.stats?.total >= 4, `total=${cand.body?.stats?.total}`)
  const rows = cand.body?.candidates ?? []
  const marta = rows.find((r) => r.name === 'Marta Farmer')
  const lino = rows.find((r) => r.name === 'Lino Chavez')
  const nadiaR = rows.find((r) => r.name === 'Nadia Okoye')
  const rexR = rows.find((r) => r.name === 'Rex Talbot')
  check('manual checklist farmed with source label', marta?.source === 'checklist_manual' && marta?.sourceLabel === 'Skills checklist · manual entry', marta?.source)
  check('checklist phone + job title + specialty farmed', marta?.phone === '(555) 111-2222' && !!marta?.jobTitle && !!marta?.specialty, `${marta?.phone} · ${marta?.jobTitle} · ${marta?.specialty}`)
  check('checklist rating + completion farmed', marta?.avgRating != null && marta?.statusLabel === 'Completed', `${marta?.statusLabel} · ${marta?.avgRating}`)
  check('link checklist phone farmed from submit', lino?.phone === '(555) 333-4444' && lino?.source === 'checklist', lino?.phone)
  check('prospect link row farmed (pay, locations, resume)', nadiaR?.source === 'prospect_link' && nadiaR?.pay.includes('2,400') && nadiaR?.locations.includes('Dallas') && nadiaR?.hasResume === true, `${nadiaR?.source} · ${nadiaR?.pay} · ${nadiaR?.locations}`)
  check('manual prospect row farmed', rexR?.source === 'prospect_manual' && rexR?.specialty === 'Telemetry', rexR?.source)
  check('every row tagged with the owning recruiter', [marta, lino, nadiaR, rexR].every((r) => r?.recruiterEmail === 'david@medstalent.com'))
  check('stats split by source', cand.body?.stats?.prospectLinks >= 1 && cand.body?.stats?.manualAdds >= 1 && cand.body?.stats?.checklists >= 2, JSON.stringify(cand.body?.stats))

  // recruiter isolation: david cannot see the master list
  const candNoAdmin = await apiFetch('/api/admin/candidates')
  check('recruiter blocked from master data 403', candNoAdmin.status === 403, `status=${candNoAdmin.status}`)
  // david's own list has ONLY his candidates (never other recruiters')
  const davidList = await apiFetch('/api/prospects')
  check('recruiter sees own rows only', davidList.body?.prospects?.every((p) => ['Nadia Okoye', 'Rex Talbot'].includes(p.candidateName)))

  // superadmin can download any resume (master data view)
  const resDl = await fetch(`${BASE}/api/prospects/${nadia.id}/resume`, { headers: { cookie: `rt_session=${adminSession}` } })
  check('superadmin downloads candidate resume', resDl.status === 200 && (resDl.headers.get('content-type') ?? '').includes('pdf'))

  // CSV export
  const csv = await fetch(`${BASE}/api/admin/candidates/export`, { headers: { cookie: `rt_session=${adminSession}` } })
  const csvText = await csv.text()
  check('master CSV export has header + rows', csv.status === 200 && csvText.includes('Source of entry') && csvText.includes('Nadia Okoye') && csvText.includes('Marta Farmer') && csvText.includes('(555) 111-2222'))

  // settings reflect final state
  const settingsFinal = await apiFetch('/api/admin/settings', { asAdmin: true })
  check('idle timeout restored to 2h', settingsFinal.body?.settings?.idleTimeoutHours === 2)

  console.log(`\n${passed} passed, ${failed} failed`)
} catch (e) {
  console.error('SCRIPT ERROR:', e.message)
  process.exitCode = 1
} finally {
  if (server) server.kill('SIGKILL')
  try { if (createdChecklists.length) await prisma.checklist.deleteMany({ where: { id: { in: createdChecklists } } }) } catch {}
  try { if (createdProspects.length) await prisma.prospect.deleteMany({ where: { id: { in: createdProspects } } }) } catch {}
  try { if (createdLinkId) await prisma.prospectLink.deleteMany({ where: { id: createdLinkId } }) } catch {}
  try { if (adminSession) await prisma.session.deleteMany({ where: { token: adminSession } }) } catch {}
  try { if (recruiterSession) await prisma.session.deleteMany({ where: { token: recruiterSession } }) } catch {}
  try {
    // restore the default kill-switch window no matter what happened above
    await prisma.platformSetting.upsert({ where: { id: 'main' }, create: { id: 'main', idleTimeoutHours: 2 }, update: { idleTimeoutHours: 2 } })
  } catch {}
  await prisma.$disconnect()
}
