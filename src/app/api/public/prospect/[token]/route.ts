import { NextRequest, NextResponse } from 'next/server'
import { after } from 'next/server'
import { db } from '@/lib/db'
import { locateRequest } from '@/lib/geo'

type Params = { params: Promise<{ token: string }> }

// GET /api/public/prospect/[token] — public candidate view (no auth).
// Works for the recruiter's permanent primary link AND any extra channel
// link (LinkedIn / WhatsApp / Facebook / SMS / Email / Other). Falls back to
// the older per-candidate links so links already shared keep working.
// Never exposes recruiter-internal remarks or labels.
//
// Location analytics: every open records the DERIVED country/region/city
// (never the raw IP) on a ProspectOpen row, tagged with a random `pv`
// visitor cookie so the recruiter can later see where each candidate
// (and the link overall) was opened from — India vs US etc. The lookup
// runs after() the response, so the form never waits on it.
export async function GET(req: NextRequest, { params }: Params) {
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

    // Visitor id — random cookie, no personal data; ties this open to a
    // later submit so "opened from India" lands on the candidate's record.
    const visitorId = req.cookies.get('pv')?.value ?? crypto.randomUUID()
    after(async () => {
      try {
        const geo = await locateRequest(req.headers)
        await db.prospectOpen.create({
          data: {
            linkId: link.id,
            visitorId,
            ...(geo
              ? { country: geo.country, countryCode: geo.countryCode, region: geo.region, city: geo.city }
              : {}),
          },
        })
      } catch {
        /* analytics must never break the form */
      }
    })

    const settings = await db.userSettings.findUnique({ where: { userId: link.userId } })
    const owner = await db.user.findUnique({ where: { id: link.userId }, select: { company: true } })
    const company = (settings?.companyName || owner?.company || '').trim() || 'your recruiter'
    const res = NextResponse.json({
      prospect: {
        mode: 'link' as const,
        company, // shown in the candidate-facing greeting
      },
    })
    res.cookies.set('pv', visitorId, {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 60 * 60 * 24 * 90, // 90 days
      path: '/',
      secure: (req.headers.get('x-forwarded-proto') ?? '').includes('https'),
    })
    return res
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
