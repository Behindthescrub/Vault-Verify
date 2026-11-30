import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { prospectDataPartial, splitName, buildProspectData } from '@/lib/prospect-schema'
import { isStage } from '@/lib/pipeline'
import { findDuplicates } from '@/lib/dedupe'

// GET /api/prospects — list current recruiter's candidates (resume bytes excluded)
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const [rows, links] = await Promise.all([
    db.prospect.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, token: true, source: true, linkId: true, label: true, candidateName: true,
        candidateEmail: true, candidatePhone: true, interest: true, remarks: true,
        status: true, stage: true, lastContactedAt: true, lastViewedAt: true, nextFollowUpAt: true,
        dataJson: true,
        resumeFilename: true, resumeSize: true, submittedAt: true, createdAt: true,
      },
    }),
    db.prospectLink.findMany({
      where: { userId: user.id },
      select: { id: true, channel: true },
    }),
  ])
  const channelOf = new Map(links.map((l) => [l.id, l.channel]))
  const prospects = rows.map((p) => ({
    id: p.id,
    token: p.token,
    source: p.source,
    channel: p.linkId
      ? channelOf.get(p.linkId) ?? 'primary'
      : p.source === 'manual'
        ? 'manual'
        : 'earlier', // legacy per-candidate links from before the channel model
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
  }))
  return NextResponse.json({ prospects })
}

// POST /api/prospects — manually add a candidate to the ATS
// (also the "create new" path of the AI/raw-data paste box).
// Only the name and one contact method are required; everything else is
// optional extra detail. If an existing candidate shares the email/phone,
// the response carries `duplicates` so the UI can offer merge-or-create.
const manualSchema = z.object({
  name: z.string().trim().min(2, 'Add a name').max(160),
  phone: z.string().trim().max(40).optional(),
  email: z.string().email().optional(),
  interest: z.string().trim().max(160).optional(),
  remarks: z.string().trim().max(4000).optional(), // first timeline note
  stage: z.string().trim().optional(), // defaults to "new"
  data: prospectDataPartial.optional(),
})

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const parsed = manualSchema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? 'Invalid input' },
        { status: 400 },
      )
    }
    const { name, phone, email, interest, remarks, stage, data: base } = parsed.data
    if (!phone && !email) {
      return NextResponse.json(
        { error: 'Add a phone number or an email — some way to reach this candidate.' },
        { status: 400 },
      )
    }
    const stageValue = stage && isStage(stage) ? stage : 'new'
    const split = splitName(name)
    const data = buildProspectData(base ?? {}, split, { phone, email })
    const now = new Date()
    const prospect = await db.prospect.create({
      data: {
        userId: user.id,
        source: 'manual',
        label: name,
        candidateName: name,
        candidateEmail: email || null,
        candidatePhone: phone || null,
        interest: interest || null,
        remarks: remarks || '',
        status: 'submitted',
        stage: stageValue,
        lastContactedAt: stageValue === 'new' ? null : now,
        submittedAt: now,
        dataJson: JSON.stringify(data),
      },
    })
    if (remarks && remarks.trim() !== '') {
      await db.prospectNote.create({
        data: { prospectId: prospect.id, kind: 'note', body: remarks.trim(), contactedAt: now },
      })
    }
    if (stageValue !== 'new') {
      await db.prospectStageHistory.create({
        data: { prospectId: prospect.id, fromStage: 'new', toStage: stageValue, createdAt: now },
      })
    }
    const duplicates = await findDuplicates(user.id, { email, phone }, prospect.id)
    return NextResponse.json({ prospect: { id: prospect.id }, duplicates })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
