'use client'

import { useCallback, useEffect, useState } from 'react'
import { AuthView } from '@/components/auth-view'
import { TopBar, Footer, type Tab } from '@/components/top-bar'
import { ChecklistsView } from '@/components/checklists-view'
import { ChecklistDetail } from '@/components/checklist-detail'
import { ManualEntry } from '@/components/manual-entry'
import { CalculatorView } from '@/components/calculator-view'
import { SettingsView } from '@/components/settings-view'
import { PublicFill } from '@/components/public-fill'
import { ProspectsView } from '@/components/prospects-view'
import { ProspectFill } from '@/components/prospect-fill'
import { CalendarView } from '@/components/calendar-view'
import { CandidateDetail } from '@/components/candidate-detail'
import { TodayPopup } from '@/components/today-popup'
import { api } from '@/lib/client-api'
import type { AppUser, UserSettings, FollowUpRow } from '@/lib/types'

type View =
  | { kind: 'tab'; tab: Tab }
  | { kind: 'checklist-detail'; id: string }
  | { kind: 'manual-entry'; id: string }

const DEFAULT_SETTINGS: UserSettings = {
  userId: '',
  companyName: null,
  companyLogoUrl: null,
  defaultOnboardingPct: 22,
  minW2: 15,
  otEnabled: false,
  aiProvider: null,
  aiApiKeySet: false,
  aiApiKeyMasked: null,
  aiProviderLabel: null,
}

export default function Home() {
  const [booted, setBooted] = useState(false)
  const [user, setUser] = useState<AppUser | null>(null)
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS)
  const [publicToken, setPublicToken] = useState<string | null>(null)
  const [prospectToken, setProspectToken] = useState<string | null>(null)
  const [view, setView] = useState<View>({ kind: 'tab', tab: 'checklists' })
  // Prefill for the New-checklist wizard opened from a submitted prospect
  const [checklistPrefill, setChecklistPrefill] = useState<{ name: string; email?: string; specialty?: string } | null>(null)
  // Global candidate drawer (opened from the table, calendar, bell, popup)
  const [openCandidateId, setOpenCandidateId] = useState<string | null>(null)
  // Bell refresh signal
  const [bellKey, setBellKey] = useState(0)
  // Morning "today's follow-ups" popup (first login of the ET day)
  const [todayRows, setTodayRows] = useState<FollowUpRow[] | null>(null)

  const pingBell = useCallback(() => setBellKey((k) => k + 1), [])

  useEffect(() => {
    // Public candidate links: /?c=<checklist token> · /?p=<prospect token>
    const params = new URLSearchParams(window.location.search)
    const c = params.get('c')
    const p = params.get('p')

    api<{ user: AppUser | null; settings: UserSettings | null }>('/api/auth/me')
      .then((d) => {
        if (c) setPublicToken(c)
        if (p) setProspectToken(p)
        if (d.user) {
          setUser(d.user)
          if (d.settings) setSettings({ ...DEFAULT_SETTINGS, ...d.settings })
          // First login of the ET day → today's follow-ups popup
          api<{ followUps: FollowUpRow[] }>('/api/followups?range=day')
            .then((f) => {
              const open = f.followUps.filter((r) => !r.doneAt)
              if (open.length === 0) return
              const key = `vv-todopop-${d.user!.id}-${new Date().toISOString().slice(0, 10)}`
              try {
                if (localStorage.getItem(key)) return
                localStorage.setItem(key, '1')
              } catch { /* storage blocked — still show */ }
              setTodayRows(open)
            })
            .catch(() => {})
        }
      })
      .catch(() => {})
      .finally(() => setBooted(true))
  }, [])

  const onAuthed = useCallback((u: AppUser) => {
    setUser(u)
    setView({ kind: 'tab', tab: 'checklists' })
    api<{ settings: UserSettings | null }>('/api/auth/me')
      .then((d) => { if (d.settings) setSettings({ ...DEFAULT_SETTINGS, ...d.settings }) })
      .catch(() => {})
    api<{ followUps: FollowUpRow[] }>('/api/followups?range=day')
      .then((f) => {
        const open = f.followUps.filter((r) => !r.doneAt)
        if (open.length > 0) setTodayRows(open)
      })
      .catch(() => {})
  }, [])

  const onLogout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {})
    setUser(null)
    setView({ kind: 'tab', tab: 'checklists' })
    setTodayRows(null)
  }, [])

  const onSettingsChange = useCallback((patch: Partial<UserSettings>) => {
    setSettings((s) => ({ ...s, ...patch }))
  }, [])

  // ─── Render ───────────────────────────────────────────────────────

  if (!booted) {
    return (
      <div className="min-h-screen flex items-center justify-center"
        style={{ background: 'linear-gradient(180deg,#f6f8fc, #eef2f9)' }}>
        <div className="w-6 h-6 border-2 border-[#CBE8D6] border-t-[#1F7A44] rounded-full animate-spin" />
      </div>
    )
  }

  // Candidate public fill — standalone, no chrome
  if (publicToken) {
    return <PublicFill token={publicToken} />
  }

  // Prospect public form — standalone, no chrome
  if (prospectToken) {
    return <ProspectFill token={prospectToken} />
  }

  if (!user) {
    return <AuthView onAuthed={onAuthed} />
  }

  let content: React.ReactNode = null
  if (view.kind === 'tab') {
    if (view.tab === 'checklists') {
      content = (
        <ChecklistsView
          prefill={checklistPrefill}
          onPrefillConsumed={() => setChecklistPrefill(null)}
          onOpenDetail={(id) => setView({ kind: 'checklist-detail', id })}
          onManualEntry={(id) => setView({ kind: 'manual-entry', id })}
        />
      )
    } else if (view.tab === 'prospects') {
      content = (
        <ProspectsView
          openCandidateId={openCandidateId}
          onOpenCandidate={setOpenCandidateId}
          aiConfigured={settings.aiApiKeySet}
          aiProviderLabel={settings.aiProviderLabel}
        />
      )
    } else if (view.tab === 'calendar') {
      content = (
        <CalendarView
          onOpenCandidate={setOpenCandidateId}
          onRefreshBell={pingBell}
        />
      )
    } else if (view.tab === 'calculator') {
      content = <CalculatorView settings={settings} onSettingsChange={onSettingsChange} />
    } else if (view.tab === 'settings') {
      content = <SettingsView user={user} settings={settings} onSettingsChange={onSettingsChange} />
    }
  } else if (view.kind === 'checklist-detail') {
    content = (
      <ChecklistDetail
        id={view.id}
        onBack={() => setView({ kind: 'tab', tab: 'checklists' })}
        onManualEntry={(id) => setView({ kind: 'manual-entry', id })}
      />
    )
  } else {
    content = (
      <ManualEntry
        id={view.id}
        onBack={() => setView({ kind: 'tab', tab: 'checklists' })}
        onSaved={() => setView({ kind: 'tab', tab: 'checklists' })}
      />
    )
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: 'linear-gradient(180deg,#f6f8fc, #eef2f9)' }}>
      <TopBar
        user={user}
        tab={view.kind === 'tab' ? view.tab : 'checklists'}
        onTab={(t) => setView({ kind: 'tab', tab: t })}
        onLogout={onLogout}
        onOpenCalendar={() => setView({ kind: 'tab', tab: 'calendar' })}
        onOpenCandidate={(id) => {
          setView({ kind: 'tab', tab: 'prospects' })
          setOpenCandidateId(id)
        }}
        bellRefreshKey={bellKey}
      />
      <main className="flex-1 w-full px-4 sm:px-6 py-7">{content}</main>

      {/* Global candidate drawer */}
      <CandidateDetail
        candidateId={openCandidateId}
        onClose={() => setOpenCandidateId(null)}
        onChanged={() => pingBell()}
        onSendChecklist={(candidate) => {
          setChecklistPrefill(candidate)
          setView({ kind: 'tab', tab: 'checklists' })
        }}
      />

      {/* Morning popup — first login of the ET day */}
      <TodayPopup
        rows={todayRows}
        onClose={() => setTodayRows(null)}
        onOpenCalendar={() => { setTodayRows(null); setView({ kind: 'tab', tab: 'calendar' }) }}
        onDone={() => pingBell()}
      />

      <Footer />
    </div>
  )
}
