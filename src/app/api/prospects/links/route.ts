import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

export const LINK_CHANNELS = ['linkedin', 'whatsapp', 'facebook', 'sms', 'email', 'other'] as const

type LinkStats = {
  opens: number
  submissions: number
  resumes: number
  phone: number
  email: number
  both: number
  lastViewedAt: Date | null
}

// GET /api/prospects/links — every share link with funnel stats.
// The PRIMARY link is auto-created on first call and can never be revoked —
// one permanent link per account from day one. Extra channel links
// (LinkedIn / WhatsApp / Facebook / SMS / Email / Other) show the recruiter
// where the responses come from.
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    // 1) make sure the permanent primary link exists
    let primary = await db.prospectLink.findFirst({
      where: { userId: user.id, channel: 'primary', revokedAt: null },
      orderBy: { createdAt: 'asc' },
    })
    if (!primary) {
      primary = await db.prospectLink.create({ data: { userId: user.id, channel: 'primary' } })
    }

    const links = await db.prospectLink.findMany({
      where: { userId: user.id, revokedAt: null },
      orderBy: [{ channel: 'asc' }, { createdAt: 'asc' }],
    })

    // 2) candidate rows per link (light select) — funnel numbers computed here
    const rows = await db.prospect.findMany({
      where: { userId: user.id, submittedAt: { not: null } },
      select: {
        linkId: true, source: true, candidateEmail: true,
        candidatePhone: true, resumeFilename: true,
      },
    })

    const byLink = new Map<string, LinkStats>()
    const overall: LinkStats = { opens: 0, submissions: 0, resumes: 0, phone: 0, email: 0, both: 0, lastViewedAt: null }

    for (const l of links) {
      byLink.set(l.id, {
        opens: l.views,
        submissions: 0, resumes: 0, phone: 0, email: 0, both: 0,
        lastViewedAt: l.lastViewedAt,
      })
      overall.opens += l.views
      if (l.lastViewedAt && (!overall.lastViewedAt || l.lastViewedAt > overall.lastViewedAt)) {
        overall.lastViewedAt = l.lastViewedAt
      }
    }

    let unattributed = 0 // link-source rows from before the channel model
    for (const r of rows) {
      const hasEmail = !!r.candidateEmail?.trim()
      const hasPhone = !!r.candidatePhone?.trim()
      // every submitted candidate counts toward the overall funnel
      overall.submissions++
      if (r.resumeFilename) overall.resumes++
      if (hasPhone) overall.phone++
      if (hasEmail) overall.email++
      if (hasPhone && hasEmail) overall.both++
      // and toward its own channel link when attributed
      const s = r.linkId ? byLink.get(r.linkId) : undefined
      if (s) {
        s.submissions++
        if (r.resumeFilename) s.resumes++
        if (hasPhone) s.phone++
        if (hasEmail) s.email++
        if (hasPhone && hasEmail) s.both++
      } else {
        unattributed++
      }
    }

    return NextResponse.json({
      links: links.map((l) => ({
        id: l.id,
        token: l.token,
        channel: l.channel,
        label: l.label,
        views: l.views,
        submissions: byLink.get(l.id)?.submissions ?? 0,
        resumes: byLink.get(l.id)?.resumes ?? 0,
        phone: byLink.get(l.id)?.phone ?? 0,
        email: byLink.get(l.id)?.email ?? 0,
        both: byLink.get(l.id)?.both ?? 0,
        lastViewedAt: l.lastViewedAt,
        archivedAt: l.archivedAt,
        createdAt: l.createdAt,
      })),
      overall: {
        ...overall,
        unattributed,
      },
    })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// POST /api/prospects/links — add a channel-tagged link
const createSchema = z.object({
  channel: z.enum(LINK_CHANNELS),
  label: z.string().trim().max(120).optional(),
})

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const parsed = createSchema.safeParse(await req.json().catch(() => ({})))
    if (!parsed.success) {
      return NextResponse.json({ error: 'Pick a channel for the new link.' }, { status: 400 })
    }
    const link = await db.prospectLink.create({
      data: { userId: user.id, channel: parsed.data.channel, label: parsed.data.label || null },
    })
    return NextResponse.json({
      link: {
        id: link.id,
        token: link.token,
        channel: link.channel,
        label: link.label,
        views: link.views,
        submissions: 0,
        resumes: 0,
        phone: 0,
        email: 0,
        both: 0,
        lastViewedAt: null,
        archivedAt: null,
        createdAt: link.createdAt,
      },
    })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
