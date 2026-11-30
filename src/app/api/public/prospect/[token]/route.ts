import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

type Params = { params: Promise<{ token: string }> }

// GET /api/public/prospect/[token] — public candidate view (no auth).
// Works for the recruiter's permanent primary link AND any extra channel
// link (LinkedIn / WhatsApp / Facebook / SMS / Email / Other). Falls back to
// the older per-candidate links so links already shared keep working.
// Never exposes recruiter-internal remarks or labels.
export async function GET(_req: NextRequest, { params }: Params) {
  const { token } = await params

  // 1) Share links — one link, many candidates. Count the open.
  const link = await db.prospectLink.findUnique({ where: { token } })
  if (link) {
    if (link.revokedAt || link.archivedAt) {
      return NextResponse.json({ error: 'This link is no longer active.' }, { status: 404 })
    }
    await db.prospectLink
      .update({ where: { id: link.id }, data: { views: { increment: 1 }, lastViewedAt: new Date() } })
      .catch(() => {})
    const settings = await db.userSettings.findUnique({ where: { userId: link.userId } })
    const owner = await db.user.findUnique({ where: { id: link.userId }, select: { company: true } })
    const company = (settings?.companyName || owner?.company || '').trim() || 'your recruiter'
    return NextResponse.json({
      prospect: {
        mode: 'link' as const,
        company, // shown in the candidate-facing greeting
      },
    })
  }

  // 2) Legacy per-candidate link (shared before the one-link model).
  const p = await db.prospect.findUnique({ where: { token } })
  if (!p) return NextResponse.json({ error: 'This link is invalid or has been removed.' }, { status: 404 })

  if (p.status === 'created' || p.status === 'sent') {
    await db.prospect.update({ where: { id: p.id }, data: { status: 'viewed' } }).catch(() => {})
  }

  const settings = await db.userSettings.findUnique({ where: { userId: p.userId } })
  const owner = await db.user.findUnique({ where: { id: p.userId }, select: { company: true } })
  const company = (settings?.companyName || owner?.company || '').trim() || 'your recruiter'

  return NextResponse.json({
    prospect: {
      mode: 'prospect' as const,
      company, // shown in the candidate-facing greeting
      interest: p.interest, // optional "we heard you may be interested in X"
      alreadySubmitted: p.status === 'submitted' || p.status === 'contacted',
    },
  })
}
