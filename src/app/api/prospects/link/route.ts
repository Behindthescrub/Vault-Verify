import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

// GET /api/prospects/link — the recruiter's ONE reusable share link.
// Auto-created on first call, then returned unchanged. Includes open
// tracking so the recruiter can see clicks vs actual candidates.
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    let link = await db.prospectLink.findFirst({
      where: { userId: user.id, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    })
    if (!link) {
      link = await db.prospectLink.create({ data: { userId: user.id } })
    }
    return NextResponse.json({
      link: {
        id: link.id,
        token: link.token,
        views: link.views,
        submissions: link.submissions,
        lastViewedAt: link.lastViewedAt,
        createdAt: link.createdAt,
      },
    })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// POST /api/prospects/link — regenerate: revokes the current link (old one
// stops working) and creates a fresh one. Use if a link leaked somewhere.
const regenerateSchema = z.object({ confirm: z.literal(true) })

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const parsed = regenerateSchema.safeParse(await req.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Missing confirmation' }, { status: 400 })
    }
    const current = await db.prospectLink.findFirst({
      where: { userId: user.id, revokedAt: null },
      orderBy: { createdAt: 'desc' },
    })
    if (current) {
      await db.prospectLink.update({ where: { id: current.id }, data: { revokedAt: new Date() } })
    }
    const link = await db.prospectLink.create({ data: { userId: user.id } })
    return NextResponse.json({
      link: {
        id: link.id,
        token: link.token,
        views: 0,
        submissions: 0,
        lastViewedAt: null,
        createdAt: link.createdAt,
      },
    })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
