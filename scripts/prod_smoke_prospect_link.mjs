// Production smoke test: one-link flow against https://vault-verify.vercel.app
// Creates a session for david, auto-creates his share link, submits a quick
// candidate through the deployed public form, verifies it lands in his list,
// then cleans up the test row + session + link (link auto-recreates on first visit).
import { PrismaClient } from '@prisma/client'
import { randomBytes } from 'crypto'

const BASE = 'https://vault-verify.vercel.app'
const prisma = new PrismaClient()
let passed = 0, failed = 0
const check = (label, cond, detail) => {
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${label}${detail ? '  [' + detail + ']' : ''}`)
  if (cond) passed++; else { failed++; process.exitCode = 1 }
}

let sessionToken = null
let candidateId = null
let linkId = null
try {
  const user = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })
  if (!user) throw new Error('test user not found')
  sessionToken = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: sessionToken, userId: user.id, expiresAt: new Date(Date.now() + 3600_000) } })
  const cookie = `rt_session=${sessionToken}`

  // 1. link auto-creates
  const l1 = await fetch(`${BASE}/api/prospects/link`, { headers: { cookie } })
  const ld = await l1.json()
  check('PROD: link auto-creates', l1.status === 200 && !!ld.link?.token, `status=${l1.status}`)
  linkId = ld.link?.id
  const linkToken = ld.link?.token

  // 2. public form opens (link mode)
  const pub = await fetch(`${BASE}/api/public/prospect/${linkToken}`)
  const pd = await pub.json()
  check('PROD: public form opens, mode=link', pub.status === 200 && pd.prospect?.mode === 'link', `company=${pd.prospect?.company}`)

  // 3. quick submit through the deployed form
  const sub = await fetch(`${BASE}/api/public/prospect/${linkToken}/submit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ firstName: 'Smoke', lastName: 'Test', phone: '(555) 000-0000', jobTitles: 'RN', consent: true }),
  })
  const sd = await sub.json().catch(() => ({}))
  check('PROD: quick submit 200 + resume token', sub.status === 200 && !!sd.token, `status=${sub.status} err=${sd.error}`)

  // 4. candidate lands in the recruiter's list
  const list = await fetch(`${BASE}/api/prospects`, { headers: { cookie } })
  const listd = await list.json()
  const row = listd.prospects?.find((p) => p.candidateName === 'Smoke Test')
  check('PROD: candidate in My candidates', !!row && row.source === 'link' && row.status === 'submitted')
  candidateId = row?.id

  // 5. cleanup: row + session + link (auto-recreates on david's first visit)
  if (candidateId) await fetch(`${BASE}/api/prospects/${candidateId}`, { method: 'DELETE', headers: { cookie } }).then((r) => check('PROD: delete test row', r.status === 200))
  const gone = await fetch(`${BASE}/api/prospects`, { headers: { cookie } }).then((r) => r.json())
  check('PROD: test row gone', !gone.prospects?.some((p) => p.id === candidateId))
  console.log(`\n${passed} passed, ${failed} failed`)
} catch (e) {
  console.error('SCRIPT ERROR:', e.message)
  process.exitCode = 1
} finally {
  try { if (candidateId) await prisma.prospect.deleteMany({ where: { id: candidateId } }) } catch {}
  try { if (linkId) await prisma.prospectLink.deleteMany({ where: { id: linkId } }) } catch {}
  try { if (sessionToken) await prisma.session.deleteMany({ where: { token: sessionToken } }) } catch {}
  await prisma.$disconnect()
}
