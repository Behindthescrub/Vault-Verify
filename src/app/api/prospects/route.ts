import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

// GET /api/prospects — list current recruiter's prospects (resume bytes excluded)
export async function GET() {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const rows = await db.prospect.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true, token: true, label: true, candidateName: true, candidateEmail: true,
      candidatePhone: true, interest: true, remarks: true, status: true, dataJson: true,
      resumeFilename: true, resumeSize: true, submittedAt: true, createdAt: true,
    },
  })
  const prospects = rows.map((p) => ({
    id: p.id,
    token: p.token,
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

// POST /api/prospects — create a prospect record + shareable link
const createSchema = z.object({
  label: z.string().trim().max(160).optional(),
  candidateName: z.string().trim().max(120).optional(),
  candidateEmail: z.string().email().optional(),
  candidatePhone: z.string().trim().max(40).optional(),
  interest: z.string().trim().max(160).optional(),
  remarks: z.string().trim().min(3).max(4000), // required internal remarks, private to the recruiter
})

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const parsed = createSchema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Internal remarks are required (min 3 characters) — why are you adding this prospect?' },
        { status: 400 },
      )
    }
    const { label, candidateName, candidateEmail, candidatePhone, interest, remarks } = parsed.data
    const prospect = await db.prospect.create({
      data: {
        userId: user.id,
        label: label || candidateName || null,
        candidateName: candidateName || null,
        candidateEmail: candidateEmail || null,
        candidatePhone: candidatePhone || null,
        interest: interest || null,
        remarks,
      },
    })
    return NextResponse.json({ prospect: { id: prospect.id, token: prospect.token } })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
