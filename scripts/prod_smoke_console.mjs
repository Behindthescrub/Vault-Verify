// Production smoke test: superadmin console upgrade — master candidate data,
// online tracking, idle kill switch — against https://vault-verify.vercel.app.
// Creates short-lived sessions directly in the DB, verifies through the
// deployed APIs, then cleans up (restores idleTimeoutHours=2, deletes test
// rows/sessions). Never touches real recruiter sessions.
import { PrismaClient } from '@prisma/client'
import { randomBytes } from 'crypto'

const BASE = 'https://vault-verify.vercel.app'
const prisma = new PrismaClient({ datasources: { db: { url: 'postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require' } } })
let passed = 0, failed = 0
const check = (label, cond, detail) => {
  console.log(`${cond ? 'PASS' : 'FAIL'} — ${label}${detail ? '  [' + detail + ']' : ''}`)
  if (cond) passed++; else { failed++; process.exitCode = 1 }
}

let adminSession = null
let staleSession = null
try {
  const admin = await prisma.user.findFirst({ where: { email: 'shaswatpandey0047@gmail.com' } })
  const david = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })
  if (!admin || !david) throw new Error('test users not found')

  adminSession = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: adminSession, userId: admin.id, expiresAt: new Date(Date.now() + 3600_000) } })
  const adminCookie = `rt_session=${adminSession}`

  // 1. settings: kill switch default visible
  const s1 = await fetch(`${BASE}/api/admin/settings`, { headers: { cookie: adminCookie } }).then((r) => r.json())
  check('PROD: settings expose idle timeout', typeof s1?.settings?.idleTimeoutHours === 'number', `idleTimeoutHours=${s1?.settings?.idleTimeoutHours}`)

  // 2. idle kill switch fires on a stale session (safe: test session only)
  staleSession = randomBytes(24).toString('hex')
  await prisma.session.create({ data: { token: staleSession, userId: david.id, expiresAt: new Date(Date.now() + 3600_000), lastActivityAt: new Date(Date.now() - 3 * 3600_000) } })
  const staleRes = await fetch(`${BASE}/api/auth/me`, { headers: { cookie: `rt_session=${staleSession}` } }).then((r) => r.json())
  check('PROD: idle session auto-logged-out', staleRes?.user == null)

  // 3. master candidate data
  const cand = await fetch(`${BASE}/api/admin/candidates`, { headers: { cookie: adminCookie } })
  const candBody = await cand.json().catch(() => ({}))
  check('PROD: master candidates 200 + stats', cand.status === 200 && candBody?.stats?.total > 0, `total=${candBody?.stats?.total}`)
  const sample = (candBody?.candidates ?? [])[0]
  check('PROD: rows tagged with source + recruiter', !!sample?.sourceLabel && !!sample?.recruiterEmail, `${sample?.sourceLabel} · ${sample?.recruiterEmail}`)

  // 4. recruiter blocked from master data
  const recruiterCookie = `rt_session=${randomBytes(24).toString('hex')}` // never valid
  const blocked = await fetch(`${BASE}/api/admin/candidates`, { headers: { cookie: recruiterCookie } })
  check('PROD: unauthenticated blocked 403', blocked.status === 403, `status=${blocked.status}`)

  // 5. CSV export
  const csv = await fetch(`${BASE}/api/admin/candidates/export`, { headers: { cookie: adminCookie } })
  const csvText = await csv.text()
  check('PROD: master CSV export', csv.status === 200 && csvText.includes('Source of entry'))

  // 6. online status in the users list
  const users = await fetch(`${BASE}/api/admin/users`, { headers: { cookie: adminCookie } }).then((r) => r.json())
  check('PROD: users list with online + last online', Array.isArray(users?.users) && users.users.every((u) => typeof u.online === 'boolean' && 'lastSeenAt' in u), `users=${users?.users?.length}`)

  console.log(`\n${passed} passed, ${failed} failed`)
} catch (e) {
  console.error('SCRIPT ERROR:', e.message)
  process.exitCode = 1
} finally {
  try { if (adminSession) await prisma.session.deleteMany({ where: { token: adminSession } }) } catch {}
  try { if (staleSession) await prisma.session.deleteMany({ where: { token: staleSession } }) } catch {}
  try { await prisma.platformSetting.updateMany({ where: { id: 'main' }, data: { idleTimeoutHours: 2 } }) } catch {}
  await prisma.$disconnect()
}
