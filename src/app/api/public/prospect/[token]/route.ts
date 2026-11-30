import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

type Params = { params: Promise<{ token: string }> }

// GET /api/public/prospect/[token] — public candidate view (no auth).
// Marks the link as viewed (created/sent → viewed) so the recruiter can
// see engagement. Never exposes recruiter-internal remarks or labels.
export async function GET(_req: NextRequest, { params }: Params) {
  const { token } = await params
  const p = await db.prospect.findUnique({ where: { token } })
  if (!p) return NextResponse.json({ error: 'This prospect link is invalid or has been removed.' }, { status: 404 })

  if (p.status === 'created' || p.status === 'sent') {
    await db.prospect.update({ where: { id: p.id }, data: { status: 'viewed' } }).catch(() => {})
  }

  const settings = await db.userSettings.findUnique({ where: { userId: p.userId } })
  const owner = await db.user.findUnique({ where: { id: p.userId }, select: { company: true } })
  const company = (settings?.companyName || owner?.company || '').trim() || 'your recruiter'

  return NextResponse.json({
    prospect: {
      company, // shown in the candidate-facing greeting
      interest: p.interest, // optional "we heard you may be interested in X"
      alreadySubmitted: p.status === 'submitted' || p.status === 'contacted',
    },
  })
}
