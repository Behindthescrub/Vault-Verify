import { cookies } from 'next/headers'
import { randomBytes } from 'crypto'
import bcrypt from 'bcryptjs'
import { db } from '@/lib/db'

export const SESSION_COOKIE = 'rt_session'
const SESSION_DAYS = 30
// Online tracking touch interval — lastActivityAt/lastSeenAt are written at
// most once a minute per active session so getCurrentUser stays cheap.
const TOUCH_INTERVAL_MS = 60_000

// Session kill switch: inactive logins are logged out after this many hours
// (PlatformSetting.idleTimeoutHours, 0 = off). Cached for a minute so the
// check doesn't add a settings query to every single request.
let idleCache: { at: number; hours: number } | null = null
export async function getIdleTimeoutHours(): Promise<number> {
  if (idleCache && Date.now() - idleCache.at < 60_000) return idleCache.hours
  let hours = 2 // safe default if settings can't be read
  try {
    const s = await db.platformSetting.findUnique({ where: { id: 'main' }, select: { idleTimeoutHours: true } })
    hours = s?.idleTimeoutHours ?? 2
  } catch { /* keep default */ }
  idleCache = { at: Date.now(), hours }
  return hours
}

/** Invalidate the cached idle-timeout after the superadmin changes it. */
export function resetIdleTimeoutCache(): void {
  idleCache = null
}

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10)
}

export function verifyPassword(plain: string, hash: string): boolean {
  try {
    return bcrypt.compareSync(plain, hash)
  } catch {
    return false
  }
}

export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000)
  await db.session.create({ data: { token, userId, expiresAt } })
  const cookieStore = await cookies()
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  })
}

export async function destroySession(): Promise<void> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE)?.value
  if (token) {
    await db.session.deleteMany({ where: { token } }).catch(() => {})
  }
  cookieStore.delete(SESSION_COOKIE)
}

export async function getCurrentUser(): Promise<{
  id: string
  email: string
  name: string | null
  company: string | null
  role: string
} | null> {
  const cookieStore = await cookies()
  const token = cookieStore.get(SESSION_COOKIE)?.value
  if (!token) return null
  const session = await db.session.findUnique({
    where: { token },
    include: { user: true },
  })
  if (!session) return null
  const now = new Date()
  if (session.expiresAt < now) {
    await db.session.delete({ where: { id: session.id } }).catch(() => {})
    return null
  }

  // Kill switch — an inactive session (default 2h, configurable in the admin
  // console) is logged out: no request has touched it within the window.
  const lastActivity = session.lastActivityAt ? new Date(session.lastActivityAt) : new Date(session.createdAt)
  const idleHours = await getIdleTimeoutHours()
  if (idleHours > 0 && now.getTime() - lastActivity.getTime() > idleHours * 60 * 60 * 1000) {
    await db.session.delete({ where: { id: session.id } }).catch(() => {})
    return null
  }

  // Online tracking — touch the session + user at most once a minute, and
  // always on the very first request (lastSeenAt never set yet).
  if (now.getTime() - lastActivity.getTime() > TOUCH_INTERVAL_MS || session.user.lastSeenAt == null) {
    await db.session
      .update({ where: { id: session.id }, data: { lastActivityAt: now } })
      .catch(() => {})
    await db.user
      .update({ where: { id: session.userId }, data: { lastSeenAt: now } })
      .catch(() => {})
  }

  const u = session.user
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    company: u.company,
    role: u.role,
  }
}

export function isSuperadmin(user: { role: string } | null): boolean {
  return user?.role === 'superadmin'
}
