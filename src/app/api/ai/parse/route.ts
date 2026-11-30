import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseCandidateText, normalizePhone, US_STATES } from '@/lib/candidate-parse'
import { findDuplicates } from '@/lib/dedupe'
import { getCurrentUser } from '@/lib/auth'
import { getUserAiConfig } from '@/lib/ai/user-config'
import { aiJson } from '@/lib/ai/provider'

// POST /api/ai/parse — the paste box. Deterministic parser FIRST (zero AI):
// extracts email, phone, date, profession, city/state/zip and a best-guess
// name. The LLM is a FALLBACK only — a single call, only when the recruiter
// has configured their own key AND the deterministic pass left real gaps.
// Always runs the duplicate check (pure DB, no AI).
const schema = z.object({
  text: z.string().trim().min(3, 'Paste the candidate info first').max(4000),
})

type AiParsed = {
  name?: string | null
  profession?: string | null
  jobTitles?: string | null
  specialty?: string | null
  interest?: string | null
  city?: string | null
  state?: string | null
  notes?: string | null
  travel?: string | null
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const parsed = schema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
    }
    const raw = parsed.data.text

    // 1) deterministic pass — always, zero tokens
    let p = parseCandidateText(raw)
    let aiUsed = false

    // 2) optional single AI fallback — only if a key is saved AND we have gaps
    const gaps = !p.name || !p.profession || !p.interest
    const ai = await getUserAiConfig(user.id)
    if (gaps && ai.configured) {
      const found = JSON.stringify({
        name: p.name, email: p.email, phone: p.phone, profession: p.profession,
        city: p.city, state: p.state, zip: p.zip, date: p.dateFound, leftover: p.notes ?? raw,
      })
      const out = await aiJson<AiParsed>({
        provider: ai.provider,
        apiKey: ai.apiKey,
        system:
          'You clean up raw healthcare-recruiter notes. Given already-extracted fields and raw text, fill ONLY the missing/uncertain fields. Reply with JSON only: {"name": "First Last" or null, "profession": canonical healthcare role or null, "jobTitles": string or null, "specialty": string or null, "interest": short opportunity phrase or null, "city": string or null, "state": 2-letter US code or null, "notes": string or null, "travel": "travel"|"local"|"relocate"|null}. Never invent an email or phone number. Keep values short.',
        prompt: `Extracted so far: ${found}\n\nRaw text: ${raw}`,
        maxTokens: 400,
      })
      if (out) {
        aiUsed = true
        if (!p.name && out.name && /^[\p{L} .'-]+$/u.test(out.name)) p = { ...p, name: out.name.trim().slice(0, 80) }
        if (!p.profession && out.profession) p = { ...p, profession: String(out.profession).slice(0, 60) }
        if (!p.city && out.city) p = { ...p, city: String(out.city).slice(0, 60) }
        if (!p.state && out.state) {
          const st = String(out.state).toUpperCase().slice(0, 2)
          if (US_STATES[st]) p = { ...p, state: st }
        }
        if (!p.interest && out.interest) p = { ...p, interest: String(out.interest).slice(0, 160) }
        if (!p.notes && out.notes) p = { ...p, notes: String(out.notes).slice(0, 400) }
      }
    }

    // normalize the phone for storage
    if (p.phone && !normalizePhone(p.phone)) {
      p = { ...p, phone: null, phoneDigits: null }
    }

    // 3) duplicate check — pure DB, always
    const duplicates = await findDuplicates(user.id, { email: p.email, phone: p.phoneDigits ?? p.phone })

    return NextResponse.json({ parsed: p, aiUsed, duplicates })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
