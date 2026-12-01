// E2E: open-location tracking ("where was the link opened from?").
// Runs a local `next start` against the production Supabase DB, walks the
// whole flow, then DELETES EVERY TRACE of the test account and verifies the
// production baseline is fully restored.
//
//   1. recruiter signup/login → primary link auto-created + a LinkedIn link
//   2. candidate opens primary link with an India IP and a US IP
//      → 2 ProspectOpen rows (derived location only, never the raw IP)
//   3. private-IP open (10.0.0.5) → row with no location (no geo call)
//   4. candidate submits the quick form (same browser cookie jar)
//      → their 2 opens get attributed to their candidate row
//   5. candidate #2 opens+submits via the LinkedIn channel link
//   6. recruiter checks: /api/prospects/links shows openLocations per link
//      + overall; /api/prospects/[id] shows opens.places on the profile
//   7. cleanup: delete the test user (cascades links/prospects/opens/
//      sessions/settings) + its welcome email log → assert baseline
//
// Usage: DATABASE_URL=<prod url> node scripts/e2e_open_tracking.mjs
import { PrismaClient } from '@prisma/client'
import { spawn } from 'node:child_process'
import { randomInt } from 'node:crypto'

const db = new PrismaClient()
const PORT = 3130
const BASE = `http://localhost:${PORT}`
const STAMP = `${Date.now()}${randomInt(100, 999)}`
const EMAIL = `opentrack_test_${STAMP}@vv.test`
const PASS = 'Test!1234'
const IP_IN = '49.36.180.123' // India (Jio, Delhi — verified geolocates to IN)
const IP_US = '8.8.8.8' // United States

let passed = 0
let failed = 0
function check(name, cond, extra = '') {
  if (cond) {
    passed++
    console.log(`  ok ${passed}. ${name}`)
  } else {
    failed++
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`)
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// curl wrapper with cookie jars: { code, body, jar }
async function curl(path, { method = 'GET', data, jar = {}, headers = {} } = {}) {
  const args = ['-s', '--max-time', '25', '-i', '-w', '\n__HTTP__%{http_code}', '-X', method]
  args.push('-H', `x-forwarded-for: ${headers.ip ?? '127.0.0.1'}`)
  for (const [k, v] of Object.entries(headers)) if (k !== 'ip') args.push('-H', `${k}: ${v}`)
  const cookieStr = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ')
  if (cookieStr) args.push('-H', `cookie: ${cookieStr}`)
  if (data) args.push('-H', 'content-type: application/json', '-d', JSON.stringify(data))
  args.push(`${BASE}${path}`)
  const { promise, resolve } = Promise.withResolvers()
  const p = spawn('curl', args)
  let out = ''
  p.stdout.on('data', (d) => (out += d))
  p.stderr.on('data', (d) => (out += d))
  p.on('close', () => resolve(out))
  out = await promise
  const m = out.match(/^HTTP\/[\d.]+ \d+[\s\S]*?\r?\n\r?\n([\s\S]*)\n__HTTP__(\d+)$/)
  if (!m) return { code: 0, body: null, jar }
  let body = null
  try {
    body = JSON.parse(m[1])
  } catch { /* non-json */ }
  const head = out.slice(0, out.indexOf('\r\n\r\n'))
  const newJar = { ...jar }
  for (const line of head.split('\r\n')) {
    const cm = line.match(/^set-cookie:\s*([^=;]+)=([^;]*)/i)
    if (cm) newJar[cm[1].trim()] = cm[2]
  }
  return { code: Number(m[2]), body, jar: newJar }
}

// poll the DB until the after() open rows land (they run after the response)
async function waitOpens(where, count, timeoutMs = 25000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    const n = await db.prospectOpen.count({ where })
    if (n >= count) return true
    await sleep(500)
  }
  return false
}

async function main() {
  // baseline BEFORE (must be restored at the end)
  const base = {
    users: await db.user.count(),
    prospects: await db.prospect.count(),
    links: await db.prospectLink.count(),
    opens: await db.prospectOpen.count(),
    logs: await db.emailLog.count(),
  }
  console.log(`baseline: ${JSON.stringify(base)}`)

  // ── start the app (detached process group so teardown kills next-server too) ──
  const server = spawn('npx', ['next', 'start', '-p', String(PORT)], { stdio: 'ignore', detached: true })
  console.log('waiting for server…')
  let up = false
  for (let i = 0; i < 60 && !up; i++) {
    const r = await curl('/api/ai/test-connection', { method: 'POST', data: {} })
    if (r.code === 401 || r.code === 200) up = true
    else await sleep(2000)
  }
  if (!up) throw new Error('server did not start')
  console.log('server up')

  try {
    // ── 1. recruiter account + links ──
    console.log('\n[1] recruiter + links')
    const su = await curl('/api/auth/signup', { method: 'POST', data: { email: EMAIL, password: PASS, company: 'OpenTrack Test' } })
    check('signup ok', su.code === 200, JSON.stringify(su.body))
    const li = await curl('/api/auth/login', { method: 'POST', data: { email: EMAIL, password: PASS } })
    check('login ok', li.code === 200)
    check('rt_session cookie captured', !!li.jar.rt_session, JSON.stringify(Object.keys(li.jar)))
    let jarR = li.jar // recruiter jar

    const links1 = await curl('/api/prospects/links', { jar: jarR })
    check('links list ok', links1.code === 200 && links1.body.links?.length >= 1, JSON.stringify(links1.body))
    const primary = links1.body.links.find((l) => l.channel === 'primary')
    check('primary link exists', !!primary)
    check('links expose openLocations []', Array.isArray(primary?.openLocations) && primary.openLocations.length === 0)
    const ch = await curl('/api/prospects/links', { method: 'POST', jar: jarR, data: { channel: 'linkedin', label: 'E2E loc' } })
    check('channel link created', ch.code === 200 && ch.body.link?.channel === 'linkedin')
    const links2 = await curl('/api/prospects/links', { jar: jarR })
    const linkedin = links2.body.links.find((l) => l.channel === 'linkedin')
    check('channel link listed', !!linkedin)

    // ── 2. opens with India + US IPs ──
    console.log('\n[2] opens from India + US')
    const open1 = await curl(`/api/public/prospect/${primary.token}`, { headers: { ip: IP_IN } })
    check('public open (IN) 200', open1.code === 200 && open1.body.prospect?.mode === 'link')
    check('pv visitor cookie set', !!open1.jar.pv, JSON.stringify(Object.keys(open1.jar)))
    let jarC1 = open1.jar
    const open2 = await curl(`/api/public/prospect/${primary.token}`, { headers: { ip: IP_US }, jar: jarC1 })
    check('public open (US) 200', open2.code === 200)
    check('India + US opens recorded (after())', await waitOpens({ linkId: primary.id }, 2))
    const rows = await db.prospectOpen.findMany({ where: { linkId: primary.id }, orderBy: { createdAt: 'asc' } })
    check('2 open rows for primary', rows.length === 2)
    check(
      'IN row country=India city=New Delhi',
      rows[0]?.country === 'India' && rows[0]?.city === 'New Delhi',
      JSON.stringify(rows[0])
    )
    check('US row country=United States', rows[1]?.country === 'United States', JSON.stringify(rows[1]))
    check('raw IP never stored', !JSON.stringify(rows).match(/\b\d+\.\d+\.\d+\.\d+\b/))
    check('visitorId ties both rows', rows.every((r) => r.visitorId === jarC1.pv))

    // ── 3. private-IP open → Unknown, no geo call ──
    console.log('\n[3] private IP → Unknown')
    await curl(`/api/public/prospect/${primary.token}`, { headers: { ip: '10.0.0.5' } })
    check('private-IP open recorded', await waitOpens({ linkId: primary.id }, 3))
    const rows3 = await db.prospectOpen.findMany({ where: { linkId: primary.id } })
    check('private-IP row has no location', rows3.some((r) => !r.country && !r.city && !r.countryCode))

    // ── 4. submit with the same visitor cookie → attribution ──
    console.log('\n[4] submit → attribution')
    const phone = `614555${String(STAMP).slice(-4)}` // unique last-10 (no real-candidate clash)
    const payload = {
      firstName: 'Open', lastName: 'Tracker', phone, email: `opentrack_${STAMP}@vv.test`,
      consent: true,
    }
    const sub = await curl(`/api/public/prospect/${primary.token}/submit`, {
      method: 'POST', data: payload, headers: { ip: IP_IN }, jar: jarC1,
    })
    check('submit ok (new candidate)', sub.code === 200 && sub.body.ok === true && !sub.body.updated, JSON.stringify(sub.body))
    let cand = null
    for (let i = 0; i < 20 && !cand; i++) {
      cand = await db.prospect.findFirst({ where: { candidateEmail: payload.email } })
      if (!cand) await sleep(500)
    }
    check('candidate row created', !!cand)
    check(
      'both opens attributed to the candidate',
      await waitOpens({ prospectId: cand?.id }, 2)
    )
    check('attribution count = 2', (await db.prospectOpen.count({ where: { prospectId: cand.id } })) === 2)

    // ── 5. candidate #2 via the LinkedIn channel link ──
    console.log('\n[5] channel link flow')
    const o3 = await curl(`/api/public/prospect/${linkedin.token}`, { headers: { ip: IP_IN } })
    check('channel open 200 + cookie', o3.code === 200 && !!o3.jar.pv)
    check('channel open recorded', await waitOpens({ linkId: linkedin.id }, 1))
    const sub2 = await curl(`/api/public/prospect/${linkedin.token}/submit`, {
      method: 'POST',
      data: { firstName: 'Channy', lastName: 'Link', phone: `614556${String(STAMP).slice(-4)}`, consent: true },
      headers: { ip: IP_IN },
      jar: o3.jar,
    })
    check('channel submit ok', sub2.code === 200 && sub2.body.ok === true)
    let cand2 = null
    for (let i = 0; i < 20 && !cand2; i++) {
      cand2 = await db.prospect.findFirst({ where: { candidateName: 'Channy Link' } })
      if (!cand2) await sleep(500)
    }
    check('channel candidate created', !!cand2)
    check('channel candidate has attributed open', await waitOpens({ prospectId: cand2?.id }, 1))

    // ── 6. recruiter-side views ──
    console.log('\n[6] recruiter views')
    const links3 = await curl('/api/prospects/links', { jar: jarR })
    const p3 = links3.body.links.find((l) => l.channel === 'primary')
    const l3 = links3.body.links.find((l) => l.channel === 'linkedin')
    const primaryLocs = p3?.openLocations ?? []
    const inRow = primaryLocs.find((x) => x.country === 'India')
    const usRow = primaryLocs.find((x) => x.country === 'United States')
    const unkRow = primaryLocs.find((x) => x.country === 'Unknown')
    check('primary openLocations: India 1', inRow?.opens === 1, JSON.stringify(primaryLocs))
    check('primary openLocations: US 1', usRow?.opens === 1)
    check('primary openLocations: Unknown 1 (private IP)', unkRow?.opens === 1)
    check('openLocations sorted desc', primaryLocs[0]?.opens >= (primaryLocs[1]?.opens ?? 0))
    check('India carries top city', (inRow?.cities ?? []).length >= 1 && inRow.cities[0].city === 'New Delhi')
    check(
      'linkedin openLocations: India 1',
      (l3?.openLocations ?? []).find((x) => x.country === 'India')?.opens === 1,
      JSON.stringify(l3?.openLocations)
    )
    const ov = links3.body.overall
    check(
      'overall.openLocations: India 2',
      (ov.openLocations ?? []).find((x) => x.country === 'India')?.opens === 2,
      JSON.stringify(ov.openLocations)
    )
    check('overall.openLocations: US 1', (ov.openLocations ?? []).find((x) => x.country === 'United States')?.opens === 1)

    const det = await curl(`/api/prospects/${cand.id}`, { jar: jarR })
    check('candidate detail ok', det.code === 200)
    const opens = det.body.prospect?.opens
    check('candidate opens.total = 2', opens?.total === 2, JSON.stringify(opens))
    check('places include India', (opens?.places ?? []).some((x) => x.label.includes('India')), JSON.stringify(opens?.places))
    check('places include United States', (opens?.places ?? []).some((x) => x.label.includes('United States')))
    check('opens.firstAt set', !!opens?.firstAt)

    // other-recruiter isolation: the real candidate stays invisible
    const krystal = await db.prospect.findFirst({ where: { candidateName: 'Krystal Wright' } })
    const det2 = await curl(`/api/prospects/${krystal?.id}`, { jar: jarR })
    check('cannot read another recruiter\u2019s candidate', det2.code === 404)
  } finally {
    // ── 7. cleanup + baseline check ──
    console.log('\n[7] cleanup')
    const u = await db.user.findUnique({ where: { email: EMAIL } })
    if (u) {
      await db.emailLog.deleteMany({ where: { toEmail: EMAIL } }) // welcome-email test entry
      await db.user.delete({ where: { id: u.id } }) // cascades sessions/settings/links/prospects/opens
      check('test user deleted', true)
    } else {
      check('test user deleted', false, 'not found for cleanup')
    }
    const after = {
      users: await db.user.count(),
      prospects: await db.prospect.count(),
      links: await db.prospectLink.count(),
      opens: await db.prospectOpen.count(),
      logs: await db.emailLog.count(),
    }
    check(
      'baseline fully restored',
      after.users === base.users && after.prospects === base.prospects &&
        after.links === base.links && after.opens === base.opens && after.logs === base.logs,
      `before=${JSON.stringify(base)} after=${JSON.stringify(after)}`
    )
    server.kill()
    try {
      process.kill(-server.pid, 'SIGTERM') // whole process group incl. next-server
    } catch { /* already gone */ }
    console.log(`\n${passed} passed, ${failed} failed`)
    if (failed > 0) process.exitCode = 1
  }
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
