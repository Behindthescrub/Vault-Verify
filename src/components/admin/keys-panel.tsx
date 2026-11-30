'use client'

// Admin console → Keys & access: shared GSA Per Diem API key, administrator
// credentials and the session kill switch (idle auto-logout).
import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { api } from '@/lib/client-api'
import type { PlatformSettingsView } from '@/lib/types'
import { KeyRound, Loader2, Save, ShieldCheck, Timer } from 'lucide-react'

const IDLE_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: '1 hour' },
  { value: 2, label: '2 hours' },
  { value: 4, label: '4 hours' },
  { value: 8, label: '8 hours' },
  { value: 0, label: 'Off' },
]

export function KeysPanel({ onCredentialsChanged }: { onCredentialsChanged: () => void }) {
  const [settings, setSettings] = useState<PlatformSettingsView | null>(null)
  const [loading, setLoading] = useState(true)

  const [gsaKey, setGsaKey] = useState('')
  const [saveMsg, setSaveMsg] = useState('')
  const [saveError, setSaveError] = useState('')
  const [busy, setBusy] = useState(false)

  // session kill switch
  const [idleHours, setIdleHours] = useState(2)

  // credentials
  const [currentPass, setCurrentPass] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newPass, setNewPass] = useState('')

  const refresh = useCallback(async () => {
    try {
      const s = await api<{ settings: PlatformSettingsView }>('/api/admin/settings')
      setSettings(s.settings)
      setIdleHours(s.settings.idleTimeoutHours ?? 2)
    } catch { /* handled by empty renders */ } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  async function saveKey() {
    setBusy(true); setSaveMsg(''); setSaveError('')
    try {
      const data = await api<{ settings: PlatformSettingsView }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ gsaApiKey: gsaKey.trim() || undefined }),
      })
      setSettings(data.settings)
      setGsaKey('')
      setSaveMsg('GSA key saved.')
      setTimeout(() => setSaveMsg(''), 3000)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  async function saveCredentials() {
    setBusy(true); setSaveMsg(''); setSaveError('')
    try {
      await api('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({
          newAdminEmail: newEmail.trim() || undefined,
          newAdminPassword: newPass || undefined,
          currentPassword: currentPass,
        }),
      })
      setCurrentPass(''); setNewEmail(''); setNewPass('')
      setSaveMsg('Admin credentials updated.')
      setTimeout(() => setSaveMsg(''), 3000)
      onCredentialsChanged() // refresh users/overview panels
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  async function saveIdle() {
    setBusy(true); setSaveMsg(''); setSaveError('')
    try {
      const data = await api<{ settings: PlatformSettingsView }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ idleTimeoutHours: idleHours }),
      })
      setSettings(data.settings)
      setIdleHours(data.settings.idleTimeoutHours ?? 2)
      setSaveMsg(
        idleHours === 0
          ? 'Kill switch off — sessions stay active until they expire.'
          : `Kill switch armed — recruiters are logged out after ${idleHours} hour${idleHours === 1 ? '' : 's'} of inactivity.`,
      )
      setTimeout(() => setSaveMsg(''), 3500)
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <div className="py-16 flex justify-center text-[#94a3b8]"><Loader2 className="w-6 h-6 animate-spin" /></div>
  }

  return (
    <div className="space-y-5">
      {(saveMsg || saveError) && (
        <div className={`text-[13px] font-semibold border-l-[3px] rounded-md px-3.5 py-2.5 ${
          saveMsg ? 'text-[#2E9E5B] bg-[#E9F5EC] border-[#34A853]' : 'text-[#E5484D] bg-[#FDEEEE] border-[#E5484D]'
        }`}>{saveMsg || saveError}</div>
      )}

      {/* GSA */}
      <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] px-6 sm:px-7 py-5">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.6px] text-[#334155] mb-1 flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-[#1F7A44]" /> GSA Per Diem API key (platform-wide)
        </h2>
        <p className="text-[12px] text-[#94a3b8] mb-3.5">
          Used by the calculator&apos;s live GSA fetch for every recruiter — only you can set it, recruiter accounts cannot override it. Get a free key at
          <a href="https://api.data.gov/sign-up/" target="_blank" rel="noreferrer" className="text-[#1F7A44] font-bold ml-1">api.data.gov</a>.
          {settings?.gsaApiKeySet && (
            <span className="block mt-1">Current key: <code className="bg-[#f1f5f9] rounded px-1.5 py-0.5">{settings.gsaApiKeyMasked}</code></span>
          )}
        </p>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex-1 min-w-[240px]">
            <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">GSA API key</Label>
            <Input type="password" value={gsaKey} onChange={(e) => setGsaKey(e.target.value)}
              placeholder={settings?.gsaApiKeySet ? 'Saved — enter a new key to replace' : 'DEMO_KEY…'} className="h-11 mt-1.5" autoComplete="off" />
          </div>
          <Button onClick={saveKey} disabled={busy} className="font-bold gap-2 h-11 mt-6 self-start"
            style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save GSA key
          </Button>
        </div>
      </div>

      {/* Session kill switch */}
      <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] px-6 sm:px-7 py-5">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.6px] text-[#334155] mb-1 flex items-center gap-2">
          <Timer className="w-4 h-4 text-[#1F7A44]" /> Session kill switch — idle auto-logout
        </h2>
        <p className="text-[12px] text-[#94a3b8] mb-3.5">
          Recruiters (and admins) are logged out automatically after this much inactivity — an idle browser tab
          left open stops counting as signed in. Takes effect immediately; anyone active right now stays logged in.
        </p>
        <div className="flex items-center gap-3 flex-wrap">
          <div className="inline-flex rounded-xl border border-[#e2e8f0] bg-white p-1 gap-0.5">
            {IDLE_OPTIONS.map((o) => (
              <button key={o.value} type="button" onClick={() => setIdleHours(o.value)}
                className={`h-9 px-3.5 rounded-lg text-[12px] font-bold cursor-pointer transition-colors ${
                  idleHours === o.value ? 'bg-[#1F7A44] text-white' : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#334155]'
                }`}>
                {o.label}
              </button>
            ))}
          </div>
          <Button onClick={saveIdle} disabled={busy} className="font-bold gap-2 h-10"
            style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save
          </Button>
          {settings?.idleTimeoutHours != null && (
            <span className="text-[11.5px] text-[#94a3b8]">
              Current: <strong className="text-[#334155]">{settings.idleTimeoutHours === 0 ? 'off' : `${settings.idleTimeoutHours} hour${settings.idleTimeoutHours === 1 ? '' : 's'}`}</strong>
            </span>
          )}
        </div>
      </div>

      {/* Credentials */}
      <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] px-6 sm:px-7 py-5">
        <h2 className="text-[13px] font-extrabold uppercase tracking-[0.6px] text-[#334155] mb-3.5 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#1F7A44]" /> Administrator credentials
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
          <div>
            <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Current password</Label>
            <Input type="password" value={currentPass} onChange={(e) => setCurrentPass(e.target.value)} className="h-11 mt-1.5" autoComplete="current-password" />
          </div>
          <div>
            <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">New email (optional)</Label>
            <Input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="admin@yourdomain.com" className="h-11 mt-1.5" />
          </div>
          <div>
            <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">New password (optional)</Label>
            <Input type="password" value={newPass} onChange={(e) => setNewPass(e.target.value)} placeholder="Min 8 characters" className="h-11 mt-1.5" autoComplete="new-password" />
          </div>
        </div>
        <Button onClick={saveCredentials} disabled={busy || !currentPass} className="font-bold gap-2 h-11 mt-4"
          style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Update credentials
        </Button>
      </div>
    </div>
  )
}
