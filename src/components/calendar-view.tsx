'use client'

// Calendar tab — follow-ups on a month grid plus the Today TO-DO panel.
// Everything is deterministic: reminders are rows the recruiter created
// (or accepted), nudges are computed (hot leads going cold). All times are
// Eastern. AI is never required.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/client-api'
import type { FollowUpRow, FollowUpNudge } from '@/lib/types'
import { etDayKey, etDayKeyToUtc, fmtEtDateTime, fmtEtClock, fmtEtDate, relDaysEt } from '@/lib/est-time'
import { parseFollowUpWhen } from '@/lib/followup-date-parse'
import { Check, ChevronLeft, ChevronRight, Clock, Flame, Loader2, Plus, Sparkles, ThermometerSun, Trash2 } from 'lucide-react'

type Props = {
  onOpenCandidate: (id: string) => void
  onRefreshBell: () => void
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function CalendarView({ onOpenCandidate, onRefreshBell }: Props) {
  const [followUps, setFollowUps] = useState<FollowUpRow[]>([])
  const [nudges, setNudges] = useState<FollowUpNudge[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return { y: now.getFullYear(), m: now.getMonth() } // month grid cursor (local for rendering, days keyed in ET)
  })
  const [selected, setSelected] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const [newTitle, setNewTitle] = useState('')
  const [newWhen, setNewWhen] = useState('')
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const d = await api<{ followUps: FollowUpRow[]; nudges: FollowUpNudge[] }>('/api/followups?range=all')
      setFollowUps(d.followUps)
      setNudges(d.nudges)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load follow-ups')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  // group open + recently-done follow-ups by ET day
  const byDay = useMemo(() => {
    const m = new Map<string, FollowUpRow[]>()
    for (const f of followUps) {
      const key = etDayKey(new Date(f.dueAt))
      m.set(key, [...(m.get(key) ?? []), f])
    }
    return m
  }, [followUps])

  const todayKey = etDayKey(new Date())

  // month grid (6 weeks)
  const grid = useMemo(() => {
    const first = new Date(cursor.y, cursor.m, 1)
    const start = new Date(first)
    start.setDate(1 - start.getDay())
    const days: { key: string; day: number; inMonth: boolean }[] = []
    for (let i = 0; i < 42; i++) {
      const d = new Date(start)
      d.setDate(start.getDate() + i)
      days.push({ key: etDayKey(d), day: d.getDate(), inMonth: d.getMonth() === cursor.m })
    }
    return days
  }, [cursor])

  const selectedRows = selected ? byDay.get(selected) ?? [] : []

  // Today + overdue panel
  const open = followUps.filter((f) => !f.doneAt)
  const overdue = open.filter((f) => etDayKey(new Date(f.dueAt)) < todayKey)
  const today = open.filter((f) => etDayKey(new Date(f.dueAt)) === todayKey)
  const tomorrowKey = etDayKey(new Date(Date.now() + 86_400_000))
  const tomorrow = open.filter((f) => etDayKey(new Date(f.dueAt)) === tomorrowKey)

  async function addFollowUp() {
    const title = newTitle.trim()
    if (!title) return
    const when = newWhen.trim() || 'tomorrow 9am'
    const parsed = parseFollowUpWhen(when)
    if (!parsed.ok) {
      alert('Could not read that date — try "tomorrow 10am", "in 2 days" or "next monday".')
      return
    }
    setBusy(true)
    try {
      await api('/api/followups', {
        method: 'POST',
        body: JSON.stringify({ title, dueAt: parsed.date.toISOString() }),
      })
      setNewTitle('')
      setNewWhen('')
      setAddOpen(false)
      await refresh()
      onRefreshBell()
    } catch { /* non-fatal */ } finally {
      setBusy(false)
    }
  }

  async function complete(f: FollowUpRow, done: boolean) {
    try {
      await api(`/api/followups/${f.id}`, { method: 'PATCH', body: JSON.stringify({ done }) })
      await refresh()
      onRefreshBell()
    } catch { /* non-fatal */ }
  }

  async function remove(f: FollowUpRow) {
    try {
      await api(`/api/followups/${f.id}`, { method: 'DELETE' })
      await refresh()
      onRefreshBell()
    } catch { /* non-fatal */ }
  }

  return (
    <div className="max-w-[1100px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[#0f172a] flex items-center gap-2.5">
            <Clock className="w-6 h-6 text-[#1F7A44]" /> Calendar
          </h1>
          <p className="text-[13px] text-[#64748b] mt-1">
            Follow-ups and reminders — all times Eastern ({fmtEtClock(new Date())})
          </p>
        </div>
        <Button onClick={() => setAddOpen(true)} className="h-11 font-bold gap-2"
          style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)', boxShadow: '0 4px 14px rgba(31,122,68,0.30)' }}>
          <Plus className="w-4 h-4" /> Add follow-up
        </Button>
      </div>

      {error && (
        <div className="mb-4 text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{error}</div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4 items-start">
        {/* Month grid */}
        <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#eef1f6] bg-[#f8fafc]">
            <button type="button" onClick={() => setCursor((c) => (c.m === 0 ? { y: c.y - 1, m: 11 } : { y: c.y, m: c.m - 1 }))}
              className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#64748b] hover:bg-white hover:text-[#0f172a] transition-colors cursor-pointer">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="text-[14px] font-extrabold text-[#0f172a]">
              {new Date(cursor.y, cursor.m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </div>
            <button type="button" onClick={() => setCursor((c) => (c.m === 11 ? { y: c.y + 1, m: 0 } : { y: c.y, m: c.m + 1 }))}
              className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-[#64748b] hover:bg-white hover:text-[#0f172a] transition-colors cursor-pointer">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-7 border-b border-[#eef1f6]">
            {WD.map((d) => (
              <div key={d} className="py-2 text-center text-[10px] font-extrabold uppercase tracking-wider text-[#94a3b8]">{d}</div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {grid.map(({ key, day, inMonth }) => {
              const rows = byDay.get(key) ?? []
              const openRows = rows.filter((r) => !r.doneAt)
              const isToday = key === todayKey
              const isSel = key === selected
              return (
                <button key={key} type="button" onClick={() => setSelected(isSel ? null : key)}
                  className={`relative min-h-[72px] border-b border-r border-[#f1f5f9] p-1.5 text-left align-top cursor-pointer transition-colors ${
                    isSel ? 'bg-[#f0faf2]' : 'hover:bg-[#f8fafc]'
                  } ${inMonth ? '' : 'opacity-40'}`}>
                  <span className={`inline-flex items-center justify-center w-6 h-6 rounded-lg text-[11.5px] font-extrabold ${
                    isToday ? 'bg-[#1F7A44] text-white' : 'text-[#475569]'
                  }`}>{day}</span>
                  <div className="mt-1 space-y-0.5">
                    {openRows.slice(0, 2).map((r) => (
                      <div key={r.id} className={`text-[9.5px] font-bold truncate rounded px-1 py-0.5 ${
                        key < todayKey ? 'bg-[#FDEEEE] text-[#B4222A]' : 'bg-[#E9F5EC] text-[#1E6B3C]'
                      }`}>
                        {r.title}
                      </div>
                    ))}
                    {openRows.length > 2 && (
                      <div className="text-[9.5px] font-extrabold text-[#94a3b8] pl-1">+{openRows.length - 2} more</div>
                    )}
                  </div>
                </button>
              )
            })}
          </div>

          {/* Selected day list */}
          {selected && (
            <div className="px-4 py-3 border-t border-[#eef1f6] bg-[#f8fafc]">
              <div className="text-[12px] font-extrabold text-[#334155] mb-2">
                {fmtEtDate(new Date(`${selected}T12:00:00`))} · {selectedRows.length} follow-up{selectedRows.length === 1 ? '' : 's'}
              </div>
              {selectedRows.length === 0 ? (
                <div className="text-[12px] text-[#94a3b8]">Nothing scheduled.</div>
              ) : (
                <div className="space-y-1.5">
                  {selectedRows.map((f) => <FollowUpRowItem key={f.id} f={f} onOpenCandidate={onOpenCandidate} onComplete={complete} onRemove={remove} todayKey={todayKey} />)}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Today TO-DO panel */}
        <div className="space-y-3">
          <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] overflow-hidden" data-testid="today-panel">
            <div className="px-4 py-3 border-b border-[#eef1f6] bg-[#f8fafc] flex items-center justify-between">
              <div className="text-[13px] font-extrabold text-[#0f172a]">Today&apos;s TO-DO</div>
              <span className="text-[11px] font-bold text-[#64748b]">{fmtEtDate(new Date())}</span>
            </div>
            <div className="p-3 space-y-2.5">
              {loading ? (
                <div className="py-6 flex justify-center text-[#94a3b8]"><Loader2 className="w-5 h-5 animate-spin" /></div>
              ) : overdue.length === 0 && today.length === 0 && nudges.length === 0 ? (
                <div className="py-6 text-center">
                  <Check className="w-7 h-7 mx-auto text-[#CBE8D6] mb-1.5" />
                  <div className="font-bold text-[13px] text-[#334155]">All clear today</div>
                  <p className="text-[11.5px] text-[#94a3b8] mt-0.5">No follow-ups due — schedule some from a candidate&apos;s profile.</p>
                </div>
              ) : (
                <>
                  {overdue.length > 0 && (
                    <Section title={`Overdue · ${overdue.length}`} tone="danger">
                      {overdue.map((f) => <FollowUpRowItem key={f.id} f={f} onOpenCandidate={onOpenCandidate} onComplete={complete} onRemove={remove} todayKey={todayKey} />)}
                    </Section>
                  )}
                  {today.length > 0 && (
                    <Section title={`Due today · ${today.length}`} tone="action">
                      {today.map((f) => <FollowUpRowItem key={f.id} f={f} onOpenCandidate={onOpenCandidate} onComplete={complete} onRemove={remove} todayKey={todayKey} />)}
                    </Section>
                  )}
                  {tomorrow.length > 0 && (
                    <Section title={`Tomorrow · ${tomorrow.length}`} tone="muted">
                      {tomorrow.map((f) => <FollowUpRowItem key={f.id} f={f} onOpenCandidate={onOpenCandidate} onComplete={complete} onRemove={remove} todayKey={todayKey} />)}
                    </Section>
                  )}
                  {nudges.length > 0 && (
                    <Section title="Going cold" tone="warn">
                      {nudges.map((n) => (
                        <button key={n.prospectId} type="button" onClick={() => onOpenCandidate(n.prospectId)}
                          className="w-full text-left rounded-xl border border-[#fde68a] bg-[#fffbeb] px-3 py-2.5 cursor-pointer hover:border-[#fbbf24] transition-colors">
                          <div className="flex items-center gap-1.5">
                            {n.daysSince <= 7
                              ? <Flame className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                              : <ThermometerSun className="w-3.5 h-3.5 text-[#C2410C] shrink-0" />}
                            <span className="text-[12.5px] font-extrabold text-[#92400e] truncate">{n.candidateName}</span>
                          </div>
                          <div className="text-[11px] text-[#a16207] font-semibold mt-0.5">{n.message}</div>
                        </button>
                      ))}
                    </Section>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Quick add dialog */}
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0f172a]/40" onClick={() => setAddOpen(false)}>
          <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="text-[16px] font-extrabold text-[#0f172a] mb-1 flex items-center gap-2">
              <Plus className="w-4 h-4 text-[#1F7A44]" /> Add a follow-up
            </div>
            <p className="text-[12px] text-[#64748b] mb-3.5">A reminder for you — it lands on the calendar and in Today&apos;s TO-DO.</p>
            <div className="space-y-2.5">
              <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Call Krystal about the Zanesville LPN role"
                className="w-full h-10 rounded-xl border border-[#d8dee9] px-3.5 text-[13.5px] outline-none focus:border-[#1F7A44]" maxLength={200} />
              <input value={newWhen} onChange={(e) => setNewWhen(e.target.value)} placeholder='When? e.g. "tomorrow 10am", "in 2 days", "monday"'
                className="w-full h-10 rounded-xl border border-[#d8dee9] px-3.5 text-[13.5px] outline-none focus:border-[#1F7A44]" maxLength={120} />
              <div className="flex items-center gap-1.5 flex-wrap">
                {['today 4pm', 'tomorrow 10am', 'in 2 days', 'next monday'].map((w) => (
                  <button key={w} type="button" onClick={() => setNewWhen(w)}
                    className="h-8 px-3 rounded-lg border border-[#e2e8f0] bg-white text-[11.5px] font-bold text-[#64748b] hover:border-[#9DDBB6] hover:text-[#1E6B3C] transition-colors cursor-pointer">
                    {w}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 mt-4">
              <Button variant="ghost" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button onClick={addFollowUp} disabled={busy || !newTitle.trim()} className="font-bold gap-2"
                style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                Schedule
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Section({ title, tone, children }: { title: string; tone: 'danger' | 'action' | 'muted' | 'warn'; children: React.ReactNode }) {
  const cls = {
    danger: 'text-[#B4222A]',
    action: 'text-[#1E6B3C]',
    muted: 'text-[#64748b]',
    warn: 'text-[#92400e]',
  }[tone]
  return (
    <div>
      <div className={`text-[10.5px] font-extrabold uppercase tracking-[0.6px] ${cls} mb-1.5`}>{title}</div>
      <div className="space-y-1.5">{children}</div>
    </div>
  )
}

function FollowUpRowItem({ f, onOpenCandidate, onComplete, onRemove, todayKey }: {
  f: FollowUpRow
  onOpenCandidate: (id: string) => void
  onComplete: (f: FollowUpRow, done: boolean) => void
  onRemove: (f: FollowUpRow) => void
  todayKey: string
}) {
  const done = !!f.doneAt
  const overdue = !done && etDayKey(new Date(f.dueAt)) < todayKey
  return (
    <div className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 ${done ? 'opacity-55 border-[#eef1f6] bg-[#fafbfc]' : overdue ? 'border-[#F5C9CA] bg-[#FDF5F5]' : 'border-[#eaeef5] bg-white'}`}>
      <button type="button" onClick={() => onComplete(f, !done)} title={done ? 'Reopen' : 'Mark done'}
        className={`w-5 h-5 rounded-md border-2 shrink-0 mt-0.5 cursor-pointer transition-colors inline-flex items-center justify-center ${
          done ? 'bg-[#1F7A44] border-[#1F7A44] text-white' : 'border-[#CBE8D6] hover:border-[#1F7A44] hover:bg-[#E9F5EC]'
        }`}>
        {done && <Check className="w-3 h-3" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className={`text-[12.5px] font-bold text-[#0f172a] ${done ? 'line-through' : ''}`}>{f.title}</div>
        <div className="flex items-center gap-2 flex-wrap mt-0.5">
          <span className={`text-[11px] font-semibold ${overdue ? 'text-[#B4222A]' : 'text-[#64748b]'}`}>
            {overdue ? 'overdue · ' : ''}{fmtEtDateTime(f.dueAt)}
          </span>
          {f.prospectId && f.prospectName && (
            <button type="button" onClick={() => onOpenCandidate(f.prospectId!)}
              className="text-[11px] font-extrabold text-[#1E6B3C] hover:underline cursor-pointer">
              {f.prospectName}
            </button>
          )}
        </div>
      </div>
      <button type="button" onClick={() => onRemove(f)} title="Delete"
        className="w-6 h-6 rounded-md inline-flex items-center justify-center text-[#cbd5e1] hover:text-[#B4222A] hover:bg-[#FDEEEE] transition-colors cursor-pointer shrink-0">
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  )
}
