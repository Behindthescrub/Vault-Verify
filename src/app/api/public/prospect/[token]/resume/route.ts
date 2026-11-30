import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

type Params = { params: Promise<{ token: string }> }

const MAX_RESUME_BYTES = 4 * 1024 * 1024 // 4 MB — Vercel body limit is 4.5 MB
const ALLOWED_EXT = ['.pdf', '.doc', '.docx']
const ALLOWED_MIME = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]

// POST /api/public/prospect/[token]/resume — optional resume upload,
// sent separately from the profile submit so the profile never fails
// because of a file. PDF/DOC/DOCX only, ≤4 MB.
export async function POST(req: NextRequest, { params }: Params) {
  const { token } = await params
  try {
    const p = await db.prospect.findUnique({ where: { token } })
    if (!p) return NextResponse.json({ error: 'This prospect link is invalid or has been removed.' }, { status: 404 })
    if (p.status === 'archived') {
      return NextResponse.json({ error: 'This prospect link is no longer active.' }, { status: 410 })
    }

    const form = await req.formData()
    const file = form.get('resume')
    if (!(file instanceof File)) return NextResponse.json({ error: 'No file uploaded.' }, { status: 400 })
    if (file.size === 0) return NextResponse.json({ error: 'The file is empty.' }, { status: 400 })
    if (file.size > MAX_RESUME_BYTES) {
      return NextResponse.json({ error: 'Resume is too large — maximum 4 MB.' }, { status: 413 })
    }
    const name = (file.name || 'resume').toLowerCase()
    const extOk = ALLOWED_EXT.some((e) => name.endsWith(e))
    const mimeOk = !file.type || ALLOWED_MIME.includes(file.type)
    if (!extOk || !mimeOk) {
      return NextResponse.json({ error: 'Only PDF, DOC or DOCX files are supported.' }, { status: 415 })
    }

    const bytes = Buffer.from(await file.arrayBuffer())
    await db.prospect.update({
      where: { id: p.id },
      data: {
        resumeFilename: (file.name || 'resume').replace(/["\\\r\n]/g, '').slice(0, 160),
        resumeMimeType: file.type || 'application/octet-stream',
        resumeSize: file.size,
        resumeData: bytes,
      },
    })
    return NextResponse.json({ ok: true, filename: file.name, size: file.size })
  } catch {
    return NextResponse.json({ error: 'Upload failed — please try again.' }, { status: 500 })
  }
}
