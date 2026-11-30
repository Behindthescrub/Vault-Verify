'use client'

// Morning popup — first login of the ET day: today's + overdue follow-ups.
// Shown once per user per ET day (gate lives in page.tsx).

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/client-api'
import type { FollowUpRow } from '@/lib/types'
import { etDayKey, fmtEtDateTime } from '@/lib/est-time'
import { AlarmClock, CalendarDays, Check, Loader2 } from 'lucide-react'

export function TodayPopup({ rows, onClose, onOpenCalendar, onDone }: {
  rows: FollowUpRow[] | null
  onClose: () => void
  onOpenCalendar: () => void
  onDone: () => void
}) {
  const [busyId, setBusyId] = useState<string | null>(null)

  if (!rows || rows.length === 0) return null

  const todayKey = etDayKey(new Date())
  const overdue = rows.filter((r) => etDayKey(new Date(r.dueAt)) < todayKey)
  const today = rows.filter((r) => etDayKey(new Date(r.dueAt)) === todayKey)

  async function complete(f: FollowUpRow) {
    setBusyId(f.id)
    try {
      await api(`/api/followups/${f.id}`, { method: 'PATCH', body: JSON.stringify({ done: true }) })
      f.doneAt = new Date().toISOString() // local optimistic mark
      onDone()
      const remaining = [...overdue, ...today].filter((r) => !r.doneAt && r.id !== f.id)
      if (remaining.length === 0) onClose()
    } catch { /* non-fatal */ } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#0f172a]/45" data-testid="today-popup">
      <div className="w-full max-w-md rounded-3xl bg-white shadow-2xl overflow-hidden">
        <div className="px-5 py-4" style={{ background: 'linear-gradient(135deg,#0A2B23 0%, #124F41 100%)' }}>
          <div className="flex items-center gap-2.5">
            <AlarmClock className="w-5 h-5 text-[#7BE3A2]" />
            <div>
              <div className="text-[15.5px] font-extrabold text-white">Today&apos;s follow-ups</div>
              <div className="text-[11.5px] text-[#A8CFB8] mt-0.5">
                {overdue.length > 0 && `${overdue.length} overdue · `}{today.length} due today — Eastern Time
              </div>
            </div>
          </div>
        </div>
        <div className="p-3 space-y-1.5 max-h-[320px] overflow-y-auto">
          {[...overdue, ...today].filter((r) => !r.doneAt).map((f) => {
            const past = etDayKey(new Date(f.dueAt)) < todayKey
            return (
              <div key={f.id} className={`flex items-start gap-2.5 rounded-2xl border px-3.5 py-2.5 ${past ? 'border-[#F5C9CA] bg-[#FDF5F5]' : 'border-[#eaeef5] bg-white'}`}>
                <button type="button" onClick={() => complete(f)} disabled={busyId === f.id} title="Mark done"
                  className="w-5 h-5 rounded-md border-2 border-[#CBE8D6] hover:border-[#1F7A44] hover:bg-[#E9F5EC] transition-colors cursor-pointer shrink-0 mt-0.5 inline-flex items-center justify-center">
                  {busyId === f.id ? <Loader2 className="w-3 h-3 animate-spin text-[#1F7A44]" /> : <Check className="w-3 h-3 text-transparent" />}
                </button>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-[#0f172a] leading-snug">{f.title}</div>
                  <div className={`text-[11px] font-bold mt-0.5 ${past ? 'text-[#B4222A]' : 'text-[#64748b]'}`}>
                    {past ? 'overdue · ' : ''}{fmtEtDateTime(f.dueAt)}
                    {f.prospectName ? ` · ${f.prospectName}` : ''}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        <div className="px-5 py-3.5 bg-[#f8fafc] border-t border-[#eef1f6] flex items-center justify-between">
          <Button variant="ghost" size="sm" className="text-[12px] font-bold" onClick={onClose}>
            Later
          </Button>
          <Button size="sm" className="font-bold gap-1.5" onClick={onOpenCalendar}
            style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
            <CalendarDays className="w-3.5 h-3.5" /> Open Today&apos;s TO-DO
          </Button>
        </div>
      </div>
    </div>
  )
}
