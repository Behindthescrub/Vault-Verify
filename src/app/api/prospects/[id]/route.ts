import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { isStage, STAGE_LABELS, type Stage } from '@/lib/pipeline'
import { prospectDataPartial, splitName, buildProspectData, type ProspectDataPartialInput } from '@/lib/prospect-schema'
import type { ProspectData } from '@/lib/prospect'

type Params = { params: Promise<{ id: string }> }

// GET /api/prospects/[id] — full candidate record for the profile drawer:
// the submitted profile, the contact/remarks timeline, the full stage
// history and the open follow-ups.
export async function GET(_req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  const p = await db.prospect.findFirst({
    where: { id, userId: user.id },
    include: {
      notes: { orderBy: [{ contactedAt: 'desc' }, { createdAt: 'desc' }] },
      stageHistory: { orderBy: { createdAt: 'desc' } },
    },
  })
  if (!p) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 })

  const [followUps, link, openRows] = await Promise.all([
    db.followUp.findMany({
      where: { prospectId: p.id, doneAt: null },
      orderBy: { dueAt: 'asc' },
    }),
    p.linkId ? db.prospectLink.findUnique({ where: { id: p.linkId }, select: { channel: true } }) : null,
    db.prospectOpen.findMany({
      where: { prospectId: p.id },
      orderBy: { createdAt: 'asc' },
      select: { country: true, countryCode: true, region: true, city: true, createdAt: true },
    }),
  ])

  // Where the link was opened from for THIS candidate (derived location
  // only — the raw IP is never stored). Grouped into place × count.
  const placeMap = new Map<string, number>()
  for (const r of openRows) {
    const label = [r.city?.trim(), r.region?.trim(), r.country?.trim()].filter(Boolean).join(', ') || 'Unknown'
    placeMap.set(label, (placeMap.get(label) ?? 0) + 1)
  }

  return NextResponse.json({
    prospect: {
      id: p.id,
      token: p.token,
      source: p.source,
      channel: link?.channel ?? (p.source === 'manual' ? 'manual' : 'earlier'),
      label: p.label,
      candidateName: p.candidateName,
      candidateEmail: p.candidateEmail,
      candidatePhone: p.candidatePhone,
      interest: p.interest,
      remarks: p.remarks,
      status: p.status,
      stage: p.stage,
      lastContactedAt: p.lastContactedAt,
      lastViewedAt: p.lastViewedAt,
      nextFollowUpAt: p.nextFollowUpAt,
      data: p.dataJson ? JSON.parse(p.dataJson) : null,
      hasResume: !!p.resumeFilename,
      resumeFilename: p.resumeFilename,
      resumeSize: p.resumeSize,
      submittedAt: p.submittedAt,
      createdAt: p.createdAt,
      notes: p.notes,
      stageHistory: p.stageHistory,
      followUps,
      opens: {
        total: openRows.length,
        firstAt: openRows[0]?.createdAt ?? null,
        lastAt: openRows[openRows.length - 1]?.createdAt ?? null,
        places: [...placeMap.entries()]
          .map(([label, count]) => ({ label, count }))
          .sort((a, b) => b.count - a.count),
      },
    },
  })
}

const absorbSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().trim().email().optional(),
  interest: z.string().trim().max(160).optional(),
  stage: z.string().trim().optional(),
  data: prospectDataPartial.optional(),
  note: z.string().trim().max(4000).optional(),
  noteKind: z.enum(['note', 'contact']).optional(),
  contactedAt: z.string().datetime().optional(),
})

const patchSchema = z.object({
  stage: z.string().trim().optional(),
  stageNote: z.string().trim().max(1000).optional(),
  interest: z.string().trim().max(160).nullable().optional(),
  markViewed: z.boolean().optional(),
  // legacy pipeline status (pre-ATS clients + admin tooling): maps onto the
  // new stage/lastContactedAt model so nothing that worked before breaks
  status: z.enum(['created', 'sent', 'viewed', 'submitted', 'contacted', 'archived']).optional(),
  remarks: z.string().trim().min(3).max(4000).optional(),
  // merge pasted/AI-parsed data INTO this existing candidate
  absorb: absorbSchema.optional(),
})

// PATCH /api/prospects/[id] —
//   { stage, stageNote? }      set ATS stage (records history + timeline entry)
//   { markViewed: true }       auto-stamp lastViewedAt (profile open)
//   { interest }                update interest line
//   { absorb: {...}, note }     merge parsed data into this candidate
//     (duplicate-merge path of the paste box; provided fields win)
export async function PATCH(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  try {
    const parsed = patchSchema.safeParse(await req.json())
    if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
    const existing = await db.prospect.findFirst({ where: { id, userId: user.id } })
    if (!existing) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 })
    const { stage, stageNote, interest, markViewed, absorb } = parsed.data
    const now = new Date()
    const data: Record<string, unknown> = {}

    if (markViewed) data.lastViewedAt = now

    if (interest !== undefined) data.interest = interest

    if (parsed.data.remarks !== undefined && parsed.data.remarks !== null) {
      data.remarks = parsed.data.remarks
    }

    // legacy status column support (pre-ATS callers + admin tooling)
    const LEGACY_ORDER = ['created', 'sent', 'viewed', 'submitted', 'contacted', 'archived']
    if (parsed.data.status !== undefined) {
      const to = parsed.data.status
      const regressed =
        to !== 'archived' &&
        LEGACY_ORDER.indexOf(to) < LEGACY_ORDER.indexOf(existing.status) &&
        existing.status !== 'archived'
      if (!regressed) {
        data.status = to
        if (to === 'contacted') {
          data.lastContactedAt = existing.lastContactedAt && existing.lastContactedAt > now ? existing.lastContactedAt : now
          if (existing.status !== 'contacted') {
            await db.prospectNote.create({
              data: { prospectId: id, kind: 'contact', body: 'Marked contacted', contactedAt: now },
            }).catch(() => {})
          }
        }
        if (to === 'archived' && existing.stage !== 'archived') {
          data.stage = 'archived'
          await db.prospectStageHistory.create({
            data: { prospectId: id, fromStage: existing.stage, toStage: 'archived' },
          }).catch(() => {})
        }
        if (to === 'submitted' && existing.status === 'archived' && existing.stage === 'archived') {
          data.stage = 'new'
        }
      }
    }

    if (stage !== undefined) {
      if (!isStage(stage)) return NextResponse.json({ error: 'Unknown stage' }, { status: 400 })
      if (stage !== existing.stage) {
        data.stage = stage
        if (stage === 'archived') data.status = 'archived'
        await db.prospectStageHistory.create({
          data: {
            prospectId: id,
            fromStage: existing.stage,
            toStage: stage,
            note: stageNote || null,
          },
        })
        await db.prospectNote.create({
          data: {
            prospectId: id,
            kind: 'stage',
            body: `Stage: ${STAGE_LABELS[existing.stage as Stage] ?? existing.stage} → ${STAGE_LABELS[stage]}${stageNote ? ` — ${stageNote}` : ''}`,
            contactedAt: now,
          },
        }).catch(() => {})
      }
    }

    if (absorb) {
      const a = absorb
      if (a.name !== undefined && a.name.trim().length >= 2) {
        data.candidateName = a.name.trim()
        data.label = existing.label ?? a.name.trim()
        const split = splitName(a.name.trim())
        data.dataJson = JSON.stringify({
          ...(existing.dataJson ? safeParse(existing.dataJson) : {}),
          firstName: split.firstName,
          lastName: split.lastName,
        })
      }
      if (a.phone !== undefined && a.phone.trim() !== '') data.candidatePhone = a.phone.trim()
      if (a.email !== undefined && a.email.trim() !== '') data.candidateEmail = a.email.trim()
      if (a.interest !== undefined && a.interest.trim() !== '') data.interest = a.interest.trim()
      if (a.stage !== undefined && isStage(a.stage) && a.stage !== existing.stage) {
        data.stage = a.stage
        await db.prospectStageHistory.create({
          data: { prospectId: id, fromStage: existing.stage, toStage: a.stage },
        }).catch(() => {})
      }
      if (a.data && Object.keys(a.data).length > 0) {
        const old = existing.dataJson ? safeParse(existing.dataJson) : {}
        const merged = { ...old, ...cleanUndefined(a.data) }
        // keep name/phone/email columns in sync with what won
        if (merged.phone && (!a.phone || a.phone === merged.phone)) data.candidatePhone = merged.phone
        if (merged.email && (!a.email || a.email === merged.email)) data.candidateEmail = merged.email
        data.dataJson = JSON.stringify(merged)
      }
      const body = a.note?.trim()
      if (body) {
        const contactedAt = a.contactedAt ? new Date(a.contactedAt) : now
        await db.prospectNote.create({
          data: { prospectId: id, kind: a.noteKind ?? 'note', body, contactedAt },
        })
        if (a.noteKind === 'contact' && (!existing.lastContactedAt || contactedAt > existing.lastContactedAt)) {
          data.lastContactedAt = contactedAt
        }
      }
      data.submittedAt = now
      data.status = 'submitted'
    }

    if (Object.keys(data).length === 0) return NextResponse.json({ ok: true })
    await db.prospect.update({ where: { id }, data })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

function safeParse(json: string): Partial<ProspectData> {
  try {
    return JSON.parse(json) as Partial<ProspectData>
  } catch {
    return {}
  }
}

function cleanUndefined(d: ProspectDataPartialInput): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(d)) {
    if (v !== undefined) out[k] = v
  }
  return out
}

// DELETE /api/prospects/[id] — remove the candidate record (resume, notes,
// stage history follow; follow-ups detach to standalone tasks).
export async function DELETE(_req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  const existing = await db.prospect.findFirst({ where: { id, userId: user.id } })
  if (!existing) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 })
  await db.prospect.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
