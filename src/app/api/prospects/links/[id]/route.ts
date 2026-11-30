import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'

type Params = { params: Promise<{ id: string }> }

// PATCH /api/prospects/links/[id] — archive / restore an extra channel link.
// The PRIMARY link is permanent and can never be stopped.
const patchSchema = z.object({ archived: z.boolean() })

export async function PATCH(req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  try {
    const parsed = patchSchema.safeParse(await req.json().catch(() => ({})))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid input' }, { status: 400 })
    const link = await db.prospectLink.findFirst({ where: { id, userId: user.id } })
    if (!link) return NextResponse.json({ error: 'Link not found' }, { status: 404 })
    if (link.channel === 'primary') {
      return NextResponse.json({ error: 'Your main link is permanent — it never stops working.' }, { status: 403 })
    }
    const updated = await db.prospectLink.update({
      where: { id },
      data: { archivedAt: parsed.data.archived ? new Date() : null },
    })
    return NextResponse.json({ ok: true, archivedAt: updated.archivedAt })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
