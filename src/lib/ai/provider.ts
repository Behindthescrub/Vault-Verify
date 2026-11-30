// BYOK AI provider adapter — Groq (OpenAI-compatible) and Google AI (Gemini)
// free tiers. This is the ONLY place the platform talks to an LLM, and it is
// only invoked as a FALLBACK when the deterministic parsers can't finish the
// job — the app never depends on AI being configured or reachable.
// One call per request, hard timeout, JSON-mode prompts, fail → null.

export type AiProvider = 'groq' | 'google'

export const AI_PROVIDERS: Record<AiProvider, { label: string; model: string; keyUrl: string }> = {
  groq: {
    label: 'Groq',
    model: 'llama-3.3-70b-versatile',
    keyUrl: 'https://console.groq.com/keys',
  },
  google: {
    label: 'Google AI',
    model: 'gemini-2.0-flash',
    keyUrl: 'https://aistudio.google.com/app/apikey',
  },
}

function extractJson(text: string): unknown | null {
  const trimmed = text.trim()
  // strip ```json fences if the model added them
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const body = fence ? fence[1] : trimmed
  const start = body.indexOf('{')
  const end = body.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return null
  try {
    return JSON.parse(body.slice(start, end + 1))
  } catch {
    return null
  }
}

export type AiCall = {
  provider: AiProvider
  apiKey: string
  system: string
  prompt: string
  maxTokens?: number
  timeoutMs?: number
}

// Returns parsed JSON, or null on any failure. Never throws.
export async function aiJson<T = unknown>(call: AiCall): Promise<T | null> {
  const { provider, apiKey, system, prompt, maxTokens = 700, timeoutMs = 12_000 } = call
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    if (provider === 'groq') {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: ctrl.signal,
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: AI_PROVIDERS.groq.model,
          temperature: 0,
          max_tokens: maxTokens,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: prompt },
          ],
        }),
      })
      if (!res.ok) return null
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[] }
      const text = json.choices?.[0]?.message?.content ?? ''
      return (extractJson(text) as T) ?? null
    }

    // google — Gemini
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${AI_PROVIDERS.google.model}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        signal: ctrl.signal,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: maxTokens,
            responseMimeType: 'application/json',
          },
        }),
      },
    )
    if (!res.ok) return null
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[]
    }
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
    return (extractJson(text) as T) ?? null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// Connectivity test for the Settings page — one tiny call, human-readable result.
export async function aiTest(
  provider: AiProvider,
  apiKey: string,
): Promise<{ ok: true; reply: string } | { ok: false; error: string }> {
  const out = await aiJson({
    provider,
    apiKey,
    system: 'You are a connectivity test. Reply with exactly {"ok": true}.',
    prompt: 'ping',
    maxTokens: 20,
    timeoutMs: 10_000,
  })
  if (out) return { ok: true, reply: `Connected — ${AI_PROVIDERS[provider].label} (${AI_PROVIDERS[provider].model}) is responding.` }
  return { ok: false, error: `${AI_PROVIDERS[provider].label} did not respond with valid JSON. Check the API key (and that the key has quota left).` }
}

// Mask a stored key for display: never send it back to the browser.
export function maskKey(key: string): string {
  if (key.length <= 10) return '••••••'
  return `${key.slice(0, 5)}…${key.slice(-4)}`
}
