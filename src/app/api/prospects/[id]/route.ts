import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

type Params = { params: Promise<{ id: string }> }

// PATCH /api/prospects/[id] — update pipeline status / internal remarks
const patchSchema = z.object({
  status: z.enum(['created', 'sent', 'viewed', 'submitted', 'contacted', 'archived']).optional(),
  remarks: z.string().trim().min(3).max(4000).optional(),
  interest: z.string().trim().max(160).nullable().optional(),
})

export async function PATCH(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  try {
    const parsed = patchSchema.safeParse(await req.json())
    if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
    const existing = await db.prospect.findFirst({ where: { id, userId: user.id } })
    if (!existing) return NextResponse.json({ error: 'Prospect not found' }, { status: 404 })
    // Never regress a submitted profile back down the pipeline.
    const order = ['created', 'sent', 'viewed', 'submitted', 'contacted', 'archived']
    if (parsed.data.status && parsed.data.status !== 'archived') {
      if (order.indexOf(parsed.data.status) < order.indexOf(existing.status) && existing.status !== 'archived') {
        parsed.data.status = undefined
      }
    }
    await db.prospect.update({
      where: { id },
      data: {
        ...(parsed.data.status ? { status: parsed.data.status } : {}),
        ...(parsed.data.remarks !== undefined ? { remarks: parsed.data.remarks } : {}),
        ...(parsed.data.interest !== undefined ? { interest: parsed.data.interest } : {}),
      },
    })
    return NextResponse.json({ ok: true })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// DELETE /api/prospects/[id] — remove the prospect record (and its resume)
export async function DELETE(_req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  const existing = await db.prospect.findFirst({ where: { id, userId: user.id } })
  if (!existing) return NextResponse.json({ error: 'Prospect not found' }, { status: 404 })
  await db.prospect.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
