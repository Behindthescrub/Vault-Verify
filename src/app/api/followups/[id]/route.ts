import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { refreshNextFollowUp } from '@/lib/followups'

type Params = { params: Promise<{ id: string }> }

const patchSchema = z.object({
  done: z.boolean().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  snoozeDays: z.number().int().min(0).max(365).optional(),
  dueAt: z.string().datetime().optional(),
})

// PATCH /api/followups/[id] — complete / reopen / edit / snooze
export async function PATCH(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  try {
    const parsed = patchSchema.safeParse(await req.json())
    if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
    const existing = await db.followUp.findFirst({ where: { id, userId: user.id } })
    if (!existing) return NextResponse.json({ error: 'Follow-up not found' }, { status: 404 })

    const data: Record<string, unknown> = {}
    if (parsed.data.done !== undefined) data.doneAt = parsed.data.done ? new Date() : null
    if (parsed.data.title !== undefined) data.title = parsed.data.title
    if (parsed.data.notes !== undefined) data.notes = parsed.data.notes
    if (parsed.data.snoozeDays !== undefined) {
      data.dueAt = new Date((existing.dueAt).getTime() + parsed.data.snoozeDays * 86_400_000)
    }
    if (parsed.data.dueAt !== undefined) data.dueAt = new Date(parsed.data.dueAt)

    const updated = await db.followUp.update({ where: { id }, data })
    if (existing.prospectId) await refreshNextFollowUp(existing.prospectId)
    return NextResponse.json({ followUp: { id: updated.id, dueAt: updated.dueAt, doneAt: updated.doneAt } })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}

// DELETE /api/followups/[id]
export async function DELETE(_req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  const existing = await db.followUp.findFirst({ where: { id, userId: user.id } })
  if (!existing) return NextResponse.json({ error: 'Follow-up not found' }, { status: 404 })
  await db.followUp.delete({ where: { id } })
  if (existing.prospectId) await refreshNextFollowUp(existing.prospectId)
  return NextResponse.json({ ok: true })
}
