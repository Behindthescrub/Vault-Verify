import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

// GET /api/prospects/link — compatibility shim for the original one-link
// endpoint: returns the recruiter's PERMANENT primary link (auto-created).
// The regenerate POST is gone on purpose — the primary link never changes
// anymore. Channel links live under /api/prospects/links.
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    let link = await db.prospectLink.findFirst({
      where: { userId: user.id, channel: 'primary', revokedAt: null },
      orderBy: { createdAt: 'asc' },
    })
    if (!link) {
      link = await db.prospectLink.create({ data: { userId: user.id, channel: 'primary' } })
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

// POST /api/prospects/link — removed: the main link is permanent now.
export async function POST() {
  return NextResponse.json(
    { error: 'Your main link is permanent — it never changes. Add a channel link instead (LinkedIn, WhatsApp…).' },
    { status: 410 },
  )
}
