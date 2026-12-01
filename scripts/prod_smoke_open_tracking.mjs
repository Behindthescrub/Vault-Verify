// Production smoke: open-location tracking on the LIVE deploy.
// Creates a throwaway recruiter, opens + submits via the real public link
// flow, checks the recruiter-side location data, then removes EVERY trace
// and asserts the production baseline is restored.
// Usage: DATABASE_URL=<prod url> node scripts/prod_smoke_open_tracking.mjs
import { PrismaClient } from '@prisma/client'
import { randomInt } from 'node:crypto'

const db = new PrismaClient()
const BASE = 'https://vault-verify.vercel.app'
const STAMP = `${Date.now()}${randomInt(100, 999)}`
const EMAIL = `opentrack_prod_${STAMP}@vv.test`
const PASS = 'Test!1234'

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

async function curl(path, { method = 'GET', data, jar = {} } = {}) {
  const args = ['-s', '--max-time', '30', '-i', '-w', '\n__HTTP__%{http_code}', '-X', method]
  const cookieStr = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ')
  if (cookieStr) args.push('-H', `cookie: ${cookieStr}`)
  if (data) args.push('-H', 'content-type: application/json', '-d', JSON.stringify(data))
  args.push(`${BASE}${path}`)
  const { promise, resolve } = Promise.withResolvers()
  const proc = Bun.spawn(['curl', ...args])
  const out = await new Response(proc.stdout).text()
  await proc.exited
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

async function main() {
  const base = {
    users: await db.user.count(),
    prospects: await db.prospect.count(),
    links: await db.prospectLink.count(),
    opens: await db.prospectOpen.count(),
    logs: await db.emailLog.count(),
  }
  console.log(`baseline: ${JSON.stringify(base)}`)
  if (base.users !== 9) {
    console.error('ABORT — unexpected baseline (expected 9 users). Not touching prod.')
    process.exit(1)
  }

  // wait for the deploy to come up
  let up = false
  for (let i = 0; i < 40 && !up; i++) {
    const r = await curl('/')
    if (r.code === 200) up = true
    else await sleep(6000)
  }
  check('live site up', up)

  // signup + login
  const su = await curl('/api/auth/signup', { method: 'POST', data: { email: EMAIL, password: PASS, company: 'OpenTrack Prod' } })
  check('signup ok', su.code === 200, JSON.stringify(su.body))
  const li = await curl('/api/auth/login', { method: 'POST', data: { email: EMAIL, password: PASS } })
  check('login ok', li.code === 200 && !!li.jar.rt_session)
  const jarR = li.jar

  // wait until the NEW build is live (links response carries openLocations)
  let primary = null
  let links = null
  for (let i = 0; i < 50 && !primary; i++) {
    const r = await curl('/api/prospects/links', { jar: jarR })
    if (r.code === 200 && r.body?.links) {
      const p = r.body.links.find((l) => l.channel === 'primary')
      if (p && Array.isArray(p.openLocations)) {
        primary = p
        links = r.body
      }
    }
    if (!primary) await sleep(6000)
  }
  check('new build live (openLocations in links API)', !!primary)

  // candidate opens the link (public, fresh cookie jar), twice
  const o1 = await curl(`/api/public/prospect/${primary.token}`)
  check('public open 200', o1.code === 200 && o1.body.prospect?.mode === 'link')
  check('pv cookie set on live', !!o1.jar.pv)
  const o2 = await curl(`/api/public/prospect/${primary.token}`, { jar: o1.jar })
  check('second open 200', o2.code === 200)

  // wait for the after() rows to land (Vercel serverless)
  let linkRow = null
  for (let i = 0; i < 30 && !linkRow; i++) {
    linkRow = await db.prospectLink.findUnique({ where: { id: primary.id } })
    if (!linkRow || linkRow.views < 2) {
      linkRow = null
      await sleep(2000)
    }
  }
  check('views counter = 2 on live', linkRow?.views === 2)
  let openRows = []
  for (let i = 0; i < 30 && openRows.length < 2; i++) {
    openRows = await db.prospectOpen.findMany({ where: { linkId: primary.id } })
    if (openRows.length < 2) await sleep(2000)
  }
  check('2 ProspectOpen rows recorded on live (after() works)', openRows.length === 2)
  const located = openRows.filter((r) => r.country)
  console.log(`  live open locations: ${JSON.stringify(openRows.map((r) => ({ country: r.country, city: r.city, region: r.region })))}`)
  check('geolocation resolved on live (country present)', located.length >= 1)
  check('raw IP never stored', !JSON.stringify(openRows).match(/\b\d+\.\d+\.\d+\.\d+\b/))

  // submit the quick form with the same cookie jar
  const payload = {
    firstName: 'Prod', lastName: 'Opentrack', phone: `614557${String(STAMP).slice(-4)}`,
    email: `opentrack_prod_cand_${STAMP}@vv.test`, consent: true,
  }
  const sub = await curl(`/api/public/prospect/${primary.token}/submit`, { method: 'POST', data: payload, jar: o1.jar })
  check('submit ok on live', sub.code === 200 && sub.body.ok === true, JSON.stringify(sub.body))

  let cand = null
  for (let i = 0; i < 20 && !cand; i++) {
    cand = await db.prospect.findFirst({ where: { candidateEmail: payload.email } })
    if (!cand) await sleep(1500)
  }
  check('candidate created on live', !!cand)
  let attr = 0
  for (let i = 0; i < 20 && attr < 2; i++) {
    attr = await db.prospectOpen.count({ where: { prospectId: cand?.id } })
    if (attr < 2) await sleep(1500)
  }
  check('opens attributed to the candidate on live', attr === 2)

  // recruiter-side: links API shows the locations, candidate detail shows opens
  const links2 = await curl('/api/prospects/links', { jar: jarR })
  const p2 = links2.body?.links?.find((l) => l.channel === 'primary')
  check(
    'links API openLocations populated',
    (p2?.openLocations ?? []).length >= 1 && p2.openLocations.reduce((a, b) => a + b.opens, 0) === 2,
    JSON.stringify(p2?.openLocations)
  )
  check('overall.openLocations populated', (links2.body?.overall?.openLocations ?? []).length >= 1)
  const det = await curl(`/api/prospects/${cand.id}`, { jar: jarR })
  check('candidate detail opens.total = 2', det.body?.prospect?.opens?.total === 2, JSON.stringify(det.body?.prospect?.opens))
  check('candidate opens places non-empty', (det.body?.prospect?.opens?.places ?? []).length >= 1)

  // ── cleanup: remove every trace + verify baseline ──
  console.log('\ncleanup')
  const u = await db.user.findUnique({ where: { email: EMAIL } })
  if (u) {
    await db.emailLog.deleteMany({ where: { toEmail: EMAIL } })
    await db.user.delete({ where: { id: u.id } })
    check('test account fully deleted', true)
  } else {
    check('test account fully deleted', false, 'not found')
  }
  const after = {
    users: await db.user.count(),
    prospects: await db.prospect.count(),
    links: await db.prospectLink.count(),
    opens: await db.prospectOpen.count(),
    logs: await db.emailLog.count(),
  }
  check(
    'production baseline restored',
    JSON.stringify(after) === JSON.stringify(base),
    `before=${JSON.stringify(base)} after=${JSON.stringify(after)}`
  )
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed > 0) process.exitCode = 1
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
