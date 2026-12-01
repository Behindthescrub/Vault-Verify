import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getCurrentUser } from '@/lib/auth'
import { aiTest, AI_PROVIDERS, type AiProvider } from '@/lib/ai/provider'

// POST /api/ai/test-connection — Settings "Test connection" button. One tiny
// call to the recruiter's own provider (Groq / Google free tier). If an
// apiKey is sent in the body it wins (testing a key before saving it);
// otherwise the saved key is used. The key is never echoed back.
// (Named "test-connection", not "test" — a bare `test/` folder is caught by
// .gitignore and would silently never deploy.)
export async function POST(req: NextRequest) {
  const user = await getCurrentUser()
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 })
  try {
    const body = (await req.json().catch(() => ({}))) as {
      provider?: string
      apiKey?: string
    }
    const provider = (
      body.provider === 'groq' || body.provider === 'google' ? body.provider : null
    ) as AiProvider | null

    const key = body.apiKey?.trim() || ''
    let useProvider: AiProvider | null = provider
    let useKey = key
    if (!useKey) {
      // fall back to the saved key (provider too, if not overridden in-body)
      const settings = await db.userSettings.findUnique({ where: { userId: user.id } })
      useKey = settings?.aiApiKey ?? ''
      if (!useProvider) {
        useProvider =
          settings?.aiProvider === 'groq' || settings?.aiProvider === 'google'
            ? (settings.aiProvider as AiProvider)
            : null
      }
    }

    if (!useProvider) {
      return NextResponse.json(
        { ok: false, error: 'Pick a provider first (Groq or Google AI).' },
        { status: 200 },
      )
    }
    if (!useKey) {
      return NextResponse.json(
        { ok: false, error: 'No API key yet — paste your key (or save one in Settings) and try again.' },
        { status: 200 },
      )
    }

    const result = await aiTest(useProvider, useKey)
    return NextResponse.json({
      ok: result.ok,
      ...(result.ok ? { reply: result.reply } : { error: result.error }),
      provider: useProvider,
      model: AI_PROVIDERS[useProvider].model,
    })
  } catch {
    return NextResponse.json({ error: 'Something went wrong' }, { status: 500 })
  }
}
