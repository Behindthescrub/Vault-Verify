import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import type { ProspectData } from '@/lib/prospect'

type Params = { params: Promise<{ token: string }> }

const dayStatus = z.enum(['work_day', 'work_night', 'available', 'off'])

const availabilitySchema = z.object({
  mode: z.enum(['fixed', 'cycle', 'unknown']),
  cycleWeeks: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  weeks: z
    .array(
      z.object({
        shift: z.enum(['day', 'night', 'evening', 'rotating']),
        window: z.string().trim().max(40).optional(),
        days: z.array(dayStatus).length(7),
      }),
    )
    .max(4)
    .optional(),
  releaseCadence: z.enum(['weekly', 'biweekly', 'monthly', 'unpredictable']).optional(),
  openToExtraShifts: z.boolean().optional(),
  timeOffNotes: z.string().trim().max(500).optional(),
})

const schema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  middleName: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().email().optional(),
  bestTimeToConnect: z.string().trim().max(120).optional(),
  timeZone: z.string().trim().max(60).optional(),
  jobTitles: z.string().trim().max(200).optional(),
  specialty: z.string().trim().max(160).optional(),
  experienceYears: z.number().min(0).max(60).optional(),
  settingsWorkedIn: z.array(z.string().trim().max(60)).max(12).optional(),
  employmentTypes: z.array(z.string().trim().max(40)).max(8).optional(),
  workBasis: z.enum(['full_time', 'part_time', 'prn', 'any']).optional(),
  shifts: z.array(z.string().trim().max(40)).max(6).optional(),
  payType: z.enum(['hourly', 'weekly', 'monthly', 'annual', 'per_shift', 'per_visit']).optional(),
  minPay: z.number().min(0).max(10000000).optional(),
  desiredPay: z.number().min(0).max(10000000).optional(),
  payFrequency: z.enum(['weekly', 'biweekly', 'twice_monthly', 'monthly', 'flexible']).optional(),
  payNegotiable: z.boolean().optional(),
  travelPreference: z.enum(['local', 'travel', 'relocate']).optional(),
  locations: z
    .array(
      z.object({
        city: z.string().trim().max(80),
        state: z.string().trim().max(30),
        radiusMiles: z.number().min(0).max(3000).optional(),
      }),
    )
    .max(10)
    .optional(),
  availability: availabilitySchema.optional(),
  startDate: z.string().trim().max(20).optional(),
  notes: z.string().trim().max(3000).optional(),
  consent: z.literal(true), // the consent box is mandatory
})

// POST /api/public/prospect/[token]/submit — candidate submits their
// career-preference profile. Token-only, no account. Requires at least
// one contact method (phone or email) and explicit consent.
export async function POST(req: NextRequest, { params }: Params) {
  const { token } = await params
  try {
    const parsed = schema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
    }
    const p = await db.prospect.findUnique({ where: { token } })
    if (!p) return NextResponse.json({ error: 'This prospect link is invalid or has been removed.' }, { status: 404 })
    if (p.status === 'submitted' || p.status === 'contacted') {
      return NextResponse.json({ error: 'This profile has already been submitted.' }, { status: 409 })
    }
    if (p.status === 'archived') {
      return NextResponse.json({ error: 'This prospect link is no longer active.' }, { status: 410 })
    }

    const d = parsed.data
    if (!d.phone && !d.email) {
      return NextResponse.json({ error: 'Add at least one way to reach you — phone or email.' }, { status: 400 })
    }

    const data: ProspectData = { ...d }
    const fullName = `${d.firstName} ${d.lastName}`.trim()
    const now = new Date()

    await db.prospect.update({
      where: { id: p.id },
      data: {
        status: 'submitted',
        submittedAt: now,
        dataJson: JSON.stringify(data),
        candidateName: p.candidateName || fullName,
        candidateEmail: p.candidateEmail || d.email || null,
        candidatePhone: p.candidatePhone || d.phone || null,
      },
    })

    return NextResponse.json({ ok: true, submittedAt: now.toISOString() })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
