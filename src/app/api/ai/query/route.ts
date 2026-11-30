import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseQueryDeterministic, queryHasFilters, type CandidateQuery } from '@/lib/query-parse'
import { US_STATES } from '@/lib/candidate-parse'
import { getCurrentUser } from '@/lib/auth'
import { getUserAiConfig } from '@/lib/ai/user-config'
import { aiJson } from '@/lib/ai/provider'

// POST /api/ai/query — the "ask" side of the box: "Pharmacist in AZ".
// Deterministic parser first (zero AI: professions, states, $pay, travel).
// If NOTHING could be extracted deterministically AND the recruiter saved
// their own key, one fallback call converts the question to filters.
// The matching itself happens client-side against the loaded rows.
const schema = z.object({ q: z.string().trim().min(2, 'Type a question first').max(300) })

export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const parsed = schema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid input' }, { status: 400 })
    }

    let query: CandidateQuery = parseQueryDeterministic(parsed.data.q)
    let aiUsed = false

    if (!queryHasFilters(query)) {
      const ai = await getUserAiConfig(user.id)
      if (ai.configured) {
        const out = await aiJson<{
          profession?: string | null
          states?: string[] | null
          minPay?: number | null
          payType?: 'hourly' | 'weekly' | null
          travel?: 'travel' | 'relocate' | null
          keywords?: string[] | null
        }>({
          provider: ai.provider,
          apiKey: ai.apiKey,
          system:
            'You convert a recruiter question into candidate-search filters. Reply JSON only: {"profession": canonical healthcare role or null, "states": ["AZ"] (2-letter US codes) or [], "minPay": number or null, "payType": "hourly"|"weekly"|null, "travel": "travel"|"relocate"|null, "keywords": [up to 4 simple lowercase words] or []}. No extra fields.',
          prompt: parsed.data.q,
          maxTokens: 200,
        })
        if (out) {
          aiUsed = true
          query = {
            profession: out.profession?.trim() || null,
            states: (out.states ?? []).map((s) => String(s).toUpperCase().slice(0, 2)).filter((s) => US_STATES[s]),
            minPay: typeof out.minPay === 'number' && out.minPay > 0 ? out.minPay : null,
            payType: out.payType === 'weekly' ? 'weekly' : out.payType === 'hourly' ? 'hourly' : null,
            travel: out.travel === 'travel' || out.travel === 'relocate' ? out.travel : null,
            shifts: [],
            keywords: (out.keywords ?? []).map((k) => String(k).toLowerCase().slice(0, 24)).filter(Boolean).slice(0, 4),
          }
        }
      }
    }

    return NextResponse.json({ query, aiUsed })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
