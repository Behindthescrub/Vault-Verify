import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { etTodayRange, daysBetweenEt } from '@/lib/est-time'
import { prospectName } from '@/lib/prospect'
import { refreshNextFollowUp } from '@/lib/followups'

// GET /api/followups — the recruiter's follow-ups.
//   ?range=day  → today + overdue (open) — bell, morning popup, Today TO-DO
//   ?range=all  → every open follow-up + those completed in the last 60 days
//                 (calendar), plus deterministic "going cold" nudges.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const range = new URL(req.url).searchParams.get('range') ?? 'all'
    const { start, end } = etTodayRange()

    // follow-ups joined with their candidate names in one pass
    const rows = await db.followUp.findMany({
      where: { userId: user.id, ...(range === 'day' ? { doneAt: null, dueAt: { lt: end } } : {}) },
      orderBy: { dueAt: 'asc' },
    })
    const prospectIds = [...new Set(rows.map((r) => r.prospectId).filter(Boolean))] as string[]
    const prospects = prospectIds.length
      ? await db.prospect.findMany({
          where: { id: { in: prospectIds } },
          select: { id: true, candidateName: true, dataJson: true, stage: true },
        })
      : []
    const nameOf = new Map(prospects.map((p) => [p.id, { name: prospectName(p) || 'Candidate', stage: p.stage }]))

    const mapped = rows.map((r) => ({
      id: r.id,
      title: r.title,
      notes: r.notes,
      dueAt: r.dueAt,
      doneAt: r.doneAt,
      source: r.source,
      prospectId: r.prospectId,
      prospectName: r.prospectId ? nameOf.get(r.prospectId)?.name ?? null : null,
      prospectStage: r.prospectId ? nameOf.get(r.prospectId)?.stage ?? null : null,
    }))

    const open = mapped.filter((r) => !r.doneAt)
    const overdue = open.filter((r) => r.dueAt < start)
    const today = open.filter((r) => r.dueAt >= start && r.dueAt < end)

    let nudges: { prospectId: string; candidateName: string; lastContactedAt: string; daysSince: number; message: string }[] = []
    if (range === 'day' || range === 'all') {
      // Deterministic going-cold nudge — no AI: hot leads (contacted 6-7 ET
      // days ago) with no open follow-up and no terminal stage.
      const now = new Date()
      const candidates = await db.prospect.findMany({
        where: {
          userId: user.id,
          lastContactedAt: { not: null },
          stage: { notIn: ['rejected', 'backout', 'archived', 'offered'] },
        },
        select: { id: true, candidateName: true, dataJson: true, lastContactedAt: true, nextFollowUpAt: true },
      })
      const openByProspect = new Set(open.filter((r) => r.prospectId).map((r) => r.prospectId))
      nudges = candidates
        .filter((c) => {
          if (openByProspect.has(c.id) || c.nextFollowUpAt) return false
          const days = daysBetweenEt(c.lastContactedAt!, now)
          return days >= 6 && days <= 13 // hot expiring (6-7) or warm sliding to cold (8-13)
        })
        .slice(0, 5)
        .map((c) => {
          const days = daysBetweenEt(c.lastContactedAt!, now)
          return {
            prospectId: c.id,
            candidateName: c.candidateName ?? 'Candidate',
            lastContactedAt: (c.lastContactedAt as Date).toISOString(),
            daysSince: days,
            message:
              days <= 7
                ? `Hot lead going cold — last contact ${days}d ago (hot ends day 7).`
                : `Lead cooling down — last contact ${days}d ago (cold after day 15).`,
          }
        })
    }

    return NextResponse.json({
      followUps: mapped,
      summary: {
        today: today.length,
        overdue: overdue.length,
        open: open.length,
      },
      nudges,
    })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// POST /api/followups — schedule a follow-up / reminder.
// Accepts "when" in recruiter shorthand ("tomorrow 10am", "in 2 days",
// "next monday") resolved on ET, or an absolute ISO dueAt.
const createSchema = z.object({
  title: z.string().trim().min(1, 'Add a short title').max(200),
  when: z.string().trim().max(120).optional(),
  dueAt: z.string().datetime().optional(),
  prospectId: z.string().trim().optional(),
  notes: z.string().trim().max(1000).optional(),
  source: z.enum(['manual', 'ai-suggested', 'system']).optional(),
})

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const parsed = createSchema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
    }
    const { title, when, dueAt, prospectId, notes, source } = parsed.data

    let whenDate: Date | null = null
    if (dueAt) {
      whenDate = new Date(dueAt)
    } else if (when) {
      // resolve shorthand on ET — parseFollowUpWhen is deterministic (no AI)
      const { parseFollowUpWhen } = await import('@/lib/followup-date-parse')
      const res = parseFollowUpWhen(when)
      if (!res.ok) {
        return NextResponse.json({ error: `Could not read that date — try "tomorrow 10am" or "in 2 days".` }, { status: 400 })
      }
      whenDate = res.date
    }
    if (!whenDate || Number.isNaN(whenDate.getTime())) {
      return NextResponse.json({ error: 'Pick when this follow-up is due.' }, { status: 400 })
    }

    let ownerId: string | null = null
    if (prospectId) {
      const p = await db.prospect.findFirst({ where: { id: prospectId, userId: user.id }, select: { id: true } })
      if (!p) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 })
      ownerId = p.id
    }

    const followUp = await db.followUp.create({
      data: {
        userId: user.id,
        prospectId: ownerId,
        title,
        notes: notes || null,
        dueAt: whenDate,
        source: source ?? 'manual',
      },
    })
    if (ownerId) await refreshNextFollowUp(ownerId)

    return NextResponse.json({
      followUp: { id: followUp.id, dueAt: followUp.dueAt },
    })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
