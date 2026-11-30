// Server-side helpers for the recruiter's BYOK AI configuration.

import { db } from '@/lib/db'
import { AI_PROVIDERS, maskKey, type AiProvider } from '@/lib/ai/provider'

export type UserAiConfig =
  | { configured: true; provider: AiProvider; apiKey: string }
  | { configured: false; provider: AiProvider | null; apiKey: null }

export async function getUserAiConfig(userId: string): Promise<UserAiConfig> {
  const settings = await db.userSettings.findUnique({ where: { userId } })
  const provider = settings?.aiProvider
  const apiKey = settings?.aiApiKey?.trim() ?? ''
  if (provider === 'groq' || provider === 'google') {
    if (apiKey) return { configured: true, provider, apiKey }
    return { configured: false, provider, apiKey: null }
  }
  return { configured: false, provider: null, apiKey: null }
}

// Safe shape for API responses — never includes the raw key.
export type AiSettingsView = {
  aiProvider: string | null
  aiApiKeySet: boolean
  aiApiKeyMasked: string | null
  aiProviderLabel: string | null
}

export function aiSettingsView(settings: {
  aiProvider: string | null
  aiApiKey: string | null
} | null): AiSettingsView {
  const provider = settings?.aiProvider === 'groq' || settings?.aiProvider === 'google' ? settings.aiProvider : null
  return {
    aiProvider: provider,
    aiApiKeySet: !!settings?.aiApiKey?.trim(),
    aiApiKeyMasked: settings?.aiApiKey?.trim() ? maskKey(settings.aiApiKey) : null,
    aiProviderLabel: provider ? AI_PROVIDERS[provider].label : null,
  }
}

// UserSettings row minus secrets (aiApiKey). Every API that returns
// user settings must pass it through here.
export type SanitizedUserSettings<T extends { aiProvider: string | null; aiApiKey: string | null }> =
  Omit<T, 'aiApiKey'> & AiSettingsView

export function sanitizeUserSettings<T extends { aiProvider: string | null; aiApiKey: string | null }>(
  settings: T,
): SanitizedUserSettings<T> {
  const { aiApiKey, ...rest } = settings
  void aiApiKey
  return { ...rest, ...aiSettingsView(settings) }
}
