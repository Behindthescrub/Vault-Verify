import { NextRequest, NextResponse } from 'next/server'
import { after } from 'next/server'
import { db } from '@/lib/db'
import { prospectDataSchema } from '@/lib/prospect-schema'
import { findDuplicates } from '@/lib/dedupe'
import { locateRequest } from '@/lib/geo'
import type { ProspectData } from '@/lib/prospect'

type Params = { params: Promise<{ token: string }> }

// Tie this visitor's link opens (the `pv` cookie) to the candidate row, so
// the recruiter sees "opened from India" on the candidate's profile. If the
// cookie is missing or never opened the form (other device), record the
// submit-time location instead — every submitted candidate ends up with at
// least one location row. Runs after() the response; never breaks the submit.
function attributeOpens(req: NextRequest, linkId: string, prospectId: string) {
  after(async () => {
    try {
      const visitorId = req.cookies.get('pv')?.value
      if (visitorId) {
        const attributed = await db.prospectOpen.updateMany({
          where: {
            linkId,
            visitorId,
            prospectId: null,
            createdAt: { gte: new Date(Date.now() - 90 * 24 * 3600 * 1000) },
          },
          data: { prospectId },
        })
        if (attributed.count > 0) return
      }
      const geo = await locateRequest(req.headers)
      await db.prospectOpen.create({
        data: {
          linkId,
          prospectId,
          visitorId: visitorId ?? null,
          ...(geo
            ? { country: geo.country, countryCode: geo.countryCode, region: geo.region, city: geo.city }
            : {}),
        },
      })
    } catch {
      /* analytics must never break the submit */
    }
  })
}

// POST /api/public/prospect/[token]/submit — candidate submits the quick
// career-preferences form. Token-only, no account. Requires name, one
// contact method (phone or email) and explicit consent.
//
// Shared-link mode: every submission creates a NEW candidate row for the
// recruiter who owns the link — UNLESS the same person already exists
// (same email or same phone last-10); then their existing row is updated
// in place (fresher answers win) instead of creating a duplicate.
// Legacy per-candidate links still update their own row once.
export async function POST(req: NextRequest, { params }: Params) {
  const { token } = await params
  try {
    const parsed = prospectDataSchema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
    }
    const d = parsed.data
    if (d.consent !== true) {
      return NextResponse.json({ error: 'Please confirm you agree before submitting.' }, { status: 400 })
    }
    if (!d.phone && !d.email) {
      return NextResponse.json({ error: 'Add at least one way to reach you — phone or email.' }, { status: 400 })
    }

    const now = new Date()

    // 1) Shared recruiter link — a fresh candidate row per submit (deduped).
    const link = await db.prospectLink.findUnique({ where: { token } })
    if (link) {
      if (link.revokedAt || link.archivedAt) {
        return NextResponse.json({ error: 'This link is no longer active.' }, { status: 410 })
      }
      const fullName = `${d.firstName} ${d.lastName}`.trim()

      const dup = (await findDuplicates(link.userId, { email: d.email, phone: d.phone }))[0]
      if (dup) {
        // Same person again — refresh their existing record, keep their stage
        // and timeline, note the update. New answers win; old extras stay.
        const existing = await db.prospect.findUnique({ where: { id: dup.id } })
        if (existing) {
          const oldData: Partial<ProspectData> = existing.dataJson
            ? (() => { try { return JSON.parse(existing.dataJson) as Partial<ProspectData> } catch { return {} } })()
            : {}
          const merged: ProspectData = { ...oldData, ...d } as ProspectData
          // New answers win — including answers that CLEAR a field. The
          // client's pay normalization (up_to → no min, starting_at → no
          // max) sends cleared fields as absent, so a plain spread would
          // let the old number linger. Drop what the new answer excludes.
          if (d.payMode === 'up_to') delete merged.minPay
          if (d.payMode === 'starting_at') delete merged.desiredPay
          if (d.payMode === 'exact' && (d.minPay ?? d.desiredPay) != null) {
            merged.minPay = d.minPay ?? d.desiredPay
            merged.desiredPay = d.minPay ?? d.desiredPay
          }
          if (d.bestContactMethod && d.bestContactMethod !== 'other') delete merged.bestContactOther
          if (d.specialties && d.specialties.length > 0) delete merged.specialty // multi-value replaces the legacy single
          await db.prospect.update({
            where: { id: existing.id },
            data: {
              dataJson: JSON.stringify(merged),
              candidateName: fullName || existing.candidateName,
              candidateEmail: d.email || existing.candidateEmail,
              candidatePhone: d.phone || existing.candidatePhone,
              submittedAt: now,
              status: existing.status === 'created' || existing.status === 'sent' || existing.status === 'viewed'
                ? 'submitted'
                : existing.status,
            },
          })
          await db.prospectNote.create({
            data: {
              prospectId: existing.id,
              kind: 'system',
              body: `Profile updated — re-submitted via the share link${link.channel !== 'primary' ? ` (${link.channel})` : ''}.`,
              contactedAt: now,
            },
          }).catch(() => {})
          await db.prospectLink
            .update({ where: { id: link.id }, data: { submissions: { increment: 1 } } })
            .catch(() => {})
          attributeOpens(req, link.id, existing.id)
          return NextResponse.json({ ok: true, submittedAt: now.toISOString(), token: existing.token, updated: true })
        }
      }

      const data: ProspectData = { ...d }
      const prospect = await db.prospect.create({
        data: {
          userId: link.userId,
          linkId: link.id,
          source: 'link',
          label: null,
          candidateName: fullName,
          candidateEmail: d.email || null,
          candidatePhone: d.phone || null,
          remarks: '',
          status: 'submitted',
          stage: 'new',
          submittedAt: now,
          dataJson: JSON.stringify(data),
        },
      })
      await db.prospectLink
        .update({ where: { id: link.id }, data: { submissions: { increment: 1 } } })
        .catch(() => {})
      attributeOpens(req, link.id, prospect.id)
      // The prospect's own token doubles as the resume-upload capability.
      return NextResponse.json({ ok: true, submittedAt: now.toISOString(), token: prospect.token })
    }

    // 2) Legacy per-candidate link — update in place, once.
    const p = await db.prospect.findUnique({ where: { token } })
    if (!p) return NextResponse.json({ error: 'This link is invalid or has been removed.' }, { status: 404 })
    if (p.status === 'submitted' || p.status === 'contacted') {
      return NextResponse.json({ error: 'This profile has already been submitted.' }, { status: 409 })
    }
    if (p.status === 'archived') {
      return NextResponse.json({ error: 'This link is no longer active.' }, { status: 410 })
    }

    const data: ProspectData = { ...d }
    const fullName = `${d.firstName} ${d.lastName}`.trim()
    await db.prospect.update({
      where: { id: p.id },
      data: {
        status: 'submitted',
        stage: p.stage === 'new' ? 'new' : p.stage,
        submittedAt: now,
        dataJson: JSON.stringify(data),
        candidateName: p.candidateName || fullName,
        candidateEmail: p.candidateEmail || d.email || null,
        candidatePhone: p.candidatePhone || d.phone || null,
      },
    })
    return NextResponse.json({ ok: true, submittedAt: now.toISOString(), token: p.token })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
