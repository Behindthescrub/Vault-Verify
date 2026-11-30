import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser, isSuperadmin } from '@/lib/auth'

type Params = { params: Promise<{ id: string }> }

// GET /api/prospects/[id]/resume — download the optional resume the
// candidate attached. The owning recruiter or the superadmin (master
// candidate data view). Served from Postgres bytes.
export async function GET(_req: NextRequest, { params }: Params) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  const { id } = await params
  const p = await db.prospect.findFirst({
    where: isSuperadmin(user) ? { id } : { id, userId: user.id },
    select: { resumeFilename: true, resumeMimeType: true, resumeData: true },
  })
  if (!p?.resumeData || !p.resumeFilename) {
    return NextResponse.json({ error: 'No resume attached' }, { status: 404 })
  }
  const bytes = Buffer.from(p.resumeData)
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': p.resumeMimeType || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${p.resumeFilename.replace(/["\\]/g, '')}"`,
      'Content-Length': String(bytes.length),
    },
  })
}
