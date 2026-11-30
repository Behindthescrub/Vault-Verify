'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/client-api'
import type { FollowUpRow } from '@/lib/types'
import { fmtEtClock, fmtEtDateTime, etDayKey } from '@/lib/est-time'
import { Calculator, CalendarDays, Check, CheckSquare, LogOut, Settings2, Users } from 'lucide-react'

export type Tab = 'checklists' | 'prospects' | 'calendar' | 'calculator' | 'settings'

const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: 'checklists', label: 'Checklists', icon: <CheckSquare className="w-4 h-4" /> },
  { key: 'prospects', label: 'Candidates', icon: <Users className="w-4 h-4" /> },
  { key: 'calendar', label: 'Calendar', icon: <CalendarDays className="w-4 h-4" /> },
  { key: 'calculator', label: 'Calculator', icon: <Calculator className="w-4 h-4" /> },
  { key: 'settings', label: 'Settings', icon: <Settings2 className="w-4 h-4" /> },
]

export function TopBar({ user, tab, onTab, onLogout, onOpenCalendar, onOpenCandidate, bellRefreshKey }: {
  user: AppUserProp
  tab: Tab
  onTab: (t: Tab) => void
  onLogout: () => void
  onOpenCalendar: () => void
  onOpenCandidate: (id: string) => void
  bellRefreshKey: number
}) {
  const [now, setNow] = useState(() => new Date())
  const [bellOpen, setBellOpen] = useState(false)
  const [rows, setRows] = useState<FollowUpRow[]>([])
  const [loaded, setLoaded] = useState(false)
  const openRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000)
    return () => clearInterval(t)
  }, [])

  const loadBell = useCallback(async () => {
    try {
      const d = await api<{ followUps: FollowUpRow[] }>('/api/followups?range=day')
      setRows(d.followUps)
    } catch { /* non-fatal */ } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => { loadBell() }, [loadBell, bellRefreshKey, tab])

  // close the dropdown on outside click
  useEffect(() => {
    if (!bellOpen) return
    const onDoc = (e: MouseEvent) => {
      if (openRef.current && !openRef.current.contains(e.target as Node)) setBellOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [bellOpen])

  const todayKey = etDayKey(now)
  const open = rows.filter((r) => !r.doneAt)
  const overdue = open.filter((r) => etDayKey(new Date(r.dueAt)) < todayKey)
  const today = open.filter((r) => etDayKey(new Date(r.dueAt)) === todayKey)
  const badge = overdue.length + today.length

  async function complete(f: FollowUpRow) {
    try {
      await api(`/api/followups/${f.id}`, { method: 'PATCH', body: JSON.stringify({ done: true }) })
      await loadBell()
    } catch { /* non-fatal */ }
  }

  return (
    <header className="no-print sticky top-0 z-40"
      style={{ background: 'linear-gradient(135deg,#0A2B23 0%, #0E3B32 60%, #124F41 100%)' }}>
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6">
        <div className="h-14 flex items-center gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <img src="/vaultverify-logo-128.png" alt="VaultVerify logo" width={30} height={30} className="rounded-lg shrink-0" />
            <span className="text-white font-extrabold text-[15px] tracking-tight hidden sm:block">Recruiter tool</span>
          </div>

          <nav className="flex-1 flex items-center gap-1 overflow-x-auto no-scrollbar" aria-label="Main navigation">
            {TABS.map((t) => (
              <button key={t.key} onClick={() => onTab(t.key)}
                aria-current={tab === t.key ? 'page' : undefined}
                className={`h-9 px-3.5 rounded-xl text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 ${
                  tab === t.key
                    ? 'bg-[#1F7A44] text-white shadow-[0_0_0_3px_rgba(31,122,68,0.25)]'
                    : 'text-[#cbd5e1] hover:text-white hover:bg-white/10'
                }`}>
                {t.icon}{t.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-1.5 shrink-0">
            {/* ET clock — the platform clock */}
            <span className="text-[11px] font-extrabold text-[#A8CFB8] hidden md:block tabular-nums tracking-wide" title="Platform clock — Eastern Time">
              {fmtEtClock(now)}
            </span>

            {/* Notification bell */}
            <div className="relative" ref={openRef} data-testid="bell">
              <button type="button" onClick={() => setBellOpen((o) => !o)} title="Today's follow-ups"
                className="relative h-9 w-9 rounded-xl inline-flex items-center justify-center text-[#cbd5e1] hover:bg-white/10 hover:text-white transition-colors cursor-pointer">
                <CalendarDays className="w-4 h-4" />
                {badge > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E5484D] text-white text-[9.5px] font-extrabold inline-flex items-center justify-center" data-testid="bell-badge">
                    {badge}
                  </span>
                )}
              </button>
              {bellOpen && (
                <div className="absolute right-0 top-11 w-[320px] rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_20px_50px_rgba(15,23,42,0.18)] overflow-hidden">
                  <div className="px-4 py-2.5 border-b border-[#eef1f6] bg-[#f8fafc] flex items-center justify-between">
                    <span className="text-[12px] font-extrabold text-[#0f172a]">Today&apos;s follow-ups</span>
                    <button type="button" className="text-[11px] font-bold text-[#1E6B3C] hover:underline cursor-pointer"
                      onClick={() => { setBellOpen(false); onOpenCalendar() }}>
                      Open calendar
                    </button>
                  </div>
                  <div className="max-h-[340px] overflow-y-auto p-2 space-y-1.5">
                    {!loaded ? (
                      <div className="py-6 text-center text-[12px] text-[#94a3b8]">Loading…</div>
                    ) : open.length === 0 ? (
                      <div className="py-6 text-center">
                        <Check className="w-6 h-6 mx-auto text-[#CBE8D6] mb-1.5" />
                        <div className="text-[12.5px] font-bold text-[#334155]">All clear today</div>
                        <div className="text-[11px] text-[#94a3b8] mt-0.5">No follow-ups due.</div>
                      </div>
                    ) : (
                      [...overdue, ...today].map((f) => {
                        const past = etDayKey(new Date(f.dueAt)) < todayKey
                        return (
                          <div key={f.id} className={`rounded-xl border px-3 py-2 ${past ? 'border-[#F5C9CA] bg-[#FDF5F5]' : 'border-[#eaeef5] bg-white'}`}>
                            <div className="flex items-start gap-2">
                              <button type="button" onClick={() => complete(f)} title="Mark done"
                                className="w-4 h-4 rounded border-2 border-[#CBE8D6] hover:border-[#1F7A44] hover:bg-[#E9F5EC] transition-colors cursor-pointer shrink-0 mt-0.5" />
                              <div className="min-w-0 flex-1">
                                <div className="text-[12px] font-bold text-[#0f172a] leading-snug">{f.title}</div>
                                <div className="flex items-center gap-2 flex-wrap mt-0.5">
                                  <span className={`text-[10.5px] font-bold ${past ? 'text-[#B4222A]' : 'text-[#64748b]'}`}>
                                    {past ? 'overdue · ' : ''}{fmtEtDateTime(f.dueAt)}
                                  </span>
                                  {f.prospectId && f.prospectName && (
                                    <button type="button" onClick={() => { setBellOpen(false); onOpenCandidate(f.prospectId!) }}
                                      className="text-[10.5px] font-extrabold text-[#1E6B3C] hover:underline cursor-pointer">
                                      {f.prospectName}
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <span className="text-[12px] text-[#A8CFB8] font-medium hidden lg:block max-w-[160px] truncate">
              {user.email}
            </span>
            <Button variant="ghost" onClick={onLogout} title="Log out"
              className="h-9 px-2.5 text-[#cbd5e1] hover:bg-white/10 hover:text-white">
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </div>
    </header>
  )
}

type AppUserProp = { email: string }

export function Footer() {
  return (
    <footer className="no-print mt-auto">
      <div className="max-w-[1100px] mx-auto px-4 py-6 text-center text-[11.5px] text-[#94a3b8]">
        Recruiter tool · skills checklists, candidate pipeline &amp; bill-to-pay calculator
      </div>
    </footer>
  )
}
