import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser, isSuperadmin } from '@/lib/auth'

const schema = z.object({ userId: z.string().min(1).max(40) })

// POST /api/admin/users/force-logout — the manual kill switch: delete every
// session for a recruiter account (and optionally the superadmin's own),
// instantly logging them out everywhere.
export async function POST(req: NextRequest) {
  const admin = await getCurrentUser()
  if (!admin || !isSuperadmin(admin)) return NextResponse.json({ error: 'Superadmin access required' }, { status: 403 })
  try {
    const parsed = schema.safeParse(await req.json())
    if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
    const { userId } = parsed.data
    const target = await db.user.findUnique({ where: { id: userId } })
    if (!target) return NextResponse.json({ error: 'User not found' }, { status: 404 })
    const r = await db.session.deleteMany({ where: { userId } })
    return NextResponse.json({ ok: true, deletedSessions: r.count })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
