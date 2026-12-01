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

type LinkLocations = {
  country: string
  countryCode: string | null
  opens: number
  cities: { city: string; opens: number }[]
}

// Group ProspectOpen rows into a location summary: top countries (desc),
// top 3 cities inside each. "Unknown" when the geolocation lookup could not
// resolve anything. Merges across links when linkId is omitted (overall).
function buildLocations(
  countryRows: { linkId: string; country: string | null; countryCode: string | null; _count: { _all: number } }[],
  cityRows: { linkId: string; countryCode: string | null; city: string | null; _count: { _all: number } }[],
  linkId?: string,
): LinkLocations[] {
  const countries = new Map<string, LinkLocations & { cityMap: Map<string, { city: string; opens: number }> }>()
  const keyOf = (code: string | null, name: string | null) => code ?? `#${name?.trim() || 'Unknown'}`

  for (const r of countryRows) {
    if (r._count._all <= 0) continue
    if (linkId && r.linkId !== linkId) continue
    const key = keyOf(r.countryCode, r.country)
    const entry =
      countries.get(key) ??
      {
        country: r.country?.trim() || r.countryCode?.trim() || 'Unknown',
        countryCode: r.countryCode?.trim() || null,
        opens: 0,
        cities: [],
        cityMap: new Map<string, { city: string; opens: number }>(),
      }
    entry.opens += r._count._all
    countries.set(key, entry)
  }

  for (const c of cityRows) {
    if (!c.city?.trim()) continue
    if (linkId && c.linkId !== linkId) continue
    const entry = countries.get(keyOf(c.countryCode, null))
    if (!entry) continue // city whose country row was filtered out
    const prev = entry.cityMap.get(c.city) ?? { city: c.city, opens: 0 }
    prev.opens += c._count._all
    entry.cityMap.set(c.city, prev)
  }

  return [...countries.values()]
    .map(({ cityMap, ...rest }) => ({
      ...rest,
      cities: [...cityMap.values()].sort((a, b) => b.opens - a.opens).slice(0, 3),
    }))
    .sort((a, b) => b.opens - a.opens)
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

    // 3) where the opens came from (India vs US …) — per link + overall.
    //    Grouped in SQL: the result is one row per link × country (tiny).
    const [opensByCountry, opensByCity] = await Promise.all([
      db.prospectOpen.groupBy({
        by: ['linkId', 'country', 'countryCode'],
        _count: { _all: true },
        where: { link: { userId: user.id } },
      }),
      db.prospectOpen.groupBy({
        by: ['linkId', 'countryCode', 'city'],
        _count: { _all: true },
        where: { link: { userId: user.id }, city: { not: null } },
      }),
    ])
    const overallLocations = buildLocations(opensByCountry, opensByCity)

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
        openLocations: buildLocations(opensByCountry, opensByCity, l.id),
      })),
      overall: {
        ...overall,
        unattributed,
        openLocations: overallLocations,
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
        openLocations: [],
      },
    })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
