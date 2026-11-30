import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { prospectDataPartial, splitName, buildProspectData } from '@/lib/prospect-schema'

// GET /api/prospects — list current recruiter's candidates (resume bytes excluded)
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const rows = await db.prospect.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, token: true, source: true, label: true, candidateName: true,
      candidateEmail: true, candidatePhone: true, interest: true, remarks: true,
      status: true, dataJson: true,
      resumeFilename: true, resumeSize: true, submittedAt: true, createdAt: true,
    },
  })
  const prospects = rows.map((p) => ({
    id: p.id,
    token: p.token,
    source: p.source,
    label: p.label,
    candidateName: p.candidateName,
    candidateEmail: p.candidateEmail,
    candidatePhone: p.candidatePhone,
    interest: p.interest,
    remarks: p.remarks,
    status: p.status,
    data: p.dataJson ? JSON.parse(p.dataJson) : null,
    hasResume: !!p.resumeFilename,
    resumeFilename: p.resumeFilename,
    resumeSize: p.resumeSize,
    submittedAt: p.submittedAt,
    createdAt: p.createdAt,
  }))
  return NextResponse.json({ prospects })
}

// POST /api/prospects — manually add a candidate to "My candidates".
// Only the name and one contact method are required; everything else is
// optional extra detail the recruiter already knows.
const manualSchema = z.object({
  name: z.string().trim().min(2, 'Add a name').max(160),
  phone: z.string().trim().max(40).optional(),
  email: z.string().email().optional(),
  interest: z.string().trim().max(160).optional(),
  remarks: z.string().trim().max(4000).optional(), // private internal notes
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
    const { name, phone, email, interest, remarks, data: base } = parsed.data
    if (!phone && !email) {
      return NextResponse.json(
        { error: 'Add a phone number or an email — some way to reach this candidate.' },
        { status: 400 },
      )
    }
    const split = splitName(name)
    const data = buildProspectData(base ?? {}, split, { phone, email })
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
        submittedAt: new Date(),
        dataJson: JSON.stringify(data),
      },
    })
    return NextResponse.json({ prospect: { id: prospect.id } })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
