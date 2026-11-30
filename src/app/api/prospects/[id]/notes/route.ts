import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

type Params = { params: Promise<{ id: string }> }

// POST /api/prospects/[id]/notes — add a timeline entry:
//   kind "note"    → internal remark (does not count as contact)
//   kind "contact" → logged contact with the candidate (stamps lastContactedAt
//                    when it is newer — this is what keeps hot/warm/cold fresh)
// contactedAt may be backdated (e.g. logging yesterday's call).
const noteSchema = z.object({
  body: z.string().trim().min(1, 'Write the note first').max(4000),
  kind: z.enum(['note', 'contact']).default('note'),
  contactedAt: z.string().datetime().optional(),
})

export async function POST(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  try {
    const parsed = noteSchema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
    }
    const existing = await db.prospect.findFirst({ where: { id, userId: user.id } })
    if (!existing) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 })

    const contactedAt = parsed.data.contactedAt ? new Date(parsed.data.contactedAt) : new Date()
    if (Number.isNaN(contactedAt.getTime())) {
      return NextResponse.json({ error: 'Invalid date' }, { status: 400 })
    }

    const note = await db.prospectNote.create({
      data: {
        prospectId: id,
        kind: parsed.data.kind,
        body: parsed.data.body,
        contactedAt,
      },
    })

    let lastContactedAt = existing.lastContactedAt
    if (parsed.data.kind === 'contact' && (!lastContactedAt || contactedAt > lastContactedAt)) {
      lastContactedAt = contactedAt
      await db.prospect.update({ where: { id }, data: { lastContactedAt } })
    }

    return NextResponse.json({ note, lastContactedAt })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
