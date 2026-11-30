import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser, isSuperadmin, getIdleTimeoutHours } from '@/lib/auth'

export async function GET() {
  const user = await getCurrentUser()
  if (!user || !isSuperadmin(user)) return NextResponse.json({ error: 'Superadmin access required' }, { status: 403 })
  try {
    const idleHours = await getIdleTimeoutHours()
    const activeSince = new Date(Date.now() - idleHours * 60 * 60 * 1000)
    const [users, activeSessions] = await Promise.all([
      db.user.findMany({
        orderBy: { createdAt: 'desc' },
        include: { _count: { select: { checklists: true, calculations: true, sessions: true, prospects: true } } },
      }),
      // Auth data: live sessions (unexpired AND active within the idle-kill
      // window — an idle session is already dead per the kill switch).
      db.session.findMany({
        where: { expiresAt: { gt: new Date() }, lastActivityAt: { gt: activeSince } },
        select: { userId: true, lastActivityAt: true },
      }),
    ])
    const now = Date.now()
    const sessionByUser = new Map<string, { count: number; last: Date }>()
    for (const s of activeSessions) {
      const cur = sessionByUser.get(s.userId)
      sessionByUser.set(s.userId, {
        count: (cur?.count ?? 0) + 1,
        last: cur && cur.last > s.lastActivityAt ? cur.last : s.lastActivityAt,
      })
    }
    return NextResponse.json({
      idleTimeoutHours: idleHours,
      users: users.map((u) => {
        const sess = sessionByUser.get(u.id)
        const lastSeen = u.lastSeenAt ? new Date(u.lastSeenAt) : null
        // Online = authenticated activity within the last 5 minutes.
        const online = !!lastSeen && now - lastSeen.getTime() < 5 * 60 * 1000
        return {
          id: u.id,
          email: u.email,
          name: u.name,
          company: u.company,
          role: u.role,
          createdAt: u.createdAt,
          checklistCount: u._count.checklists,
          calculationCount: u._count.calculations,
          prospectCount: u._count.prospects,
          activeSessions: sess?.count ?? 0,
          online,
          lastSeenAt: u.lastSeenAt,
          lastSessionActivityAt: sess?.last ?? null,
        }
      }),
    })
  } catch (e) {
    console.error('[api/admin/users] GET failed:', e)
    return NextResponse.json({ error: 'Failed to load users' }, { status: 500 })
  }
}
