'use client'

// Candidate profile drawer — the ATS record. Self-fetching: every surface
// (candidates table, calendar, bell, morning popup) opens it by id.
//   Header    contact actions, stage selector, heat badge, follow-up chip
//   Profile   the submitted quick-form data + remarks
//   Timeline  dated contact log + remarks (backdatable) + auto stage events
//   History   full stage sequence (submitted → interview → rejected …)
//   Follow-ups  schedule (chips + custom), complete, snooze

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/client-api'
import type { ProspectDetailRow } from '@/lib/types'
import { STAGES, STAGE_LABELS, STAGE_BADGE, QUICK_NEXT, heatFromLastContact, HEAT_LABELS, isStage, type Stage } from '@/lib/pipeline'
import { fmtEtDate, fmtEtDateTime, relDaysEt } from '@/lib/est-time'
import { parseFollowUpWhen } from '@/lib/followup-date-parse'
import {
  PAY_FREQUENCY_LABELS, WORK_BASIS_LABELS, TRAVEL_LABELS,
  DAY_LABELS, paySummary, locationsSummary, availabilitySummary, specialtySummary, bestContactSummary,
  type ProspectData, type Availability,
} from '@/lib/prospect'
import {
  Archive, Bell, CalendarClock, Check, CheckSquare, ChevronDown, Clock, Copy, Download,
  Flame, History, Loader2, Mail, MapPin, Paperclip, Phone, Plus, Send, Snowflake, StickyNote, ThermometerSun, Trash2, UserRound, X,
} from 'lucide-react'

export function candidateDisplayName(p: { candidateName?: string | null; data?: ProspectData | null; label?: string | null }): string {
  if (p.candidateName) return p.candidateName
  if (p.data?.firstName || p.data?.lastName) return `${p.data.firstName ?? ''} ${p.data.lastName ?? ''}`.trim()
  return p.label ?? 'Candidate'
}

type Props = {
  candidateId: string | null
  onClose: () => void
  onChanged: () => void // refresh whatever list opened this
  onSendChecklist?: (candidate: { name: string; email?: string; specialty?: string }) => void
}

export function CandidateDetail({ candidateId, onClose, onChanged, onSendChecklist }: Props) {
  const [detail, setDetail] = useState<ProspectDetailRow | null>(null)
  const [loading, setLoading] = useState(false)
  const [tab, setTab] = useState<'profile' | 'timeline' | 'history' | 'followups'>('profile')
  const [noteBody, setNoteBody] = useState('')
  const [noteDate, setNoteDate] = useState('') // optional backdate yyyy-mm-dd
  const [savingNote, setSavingNote] = useState(false)
  const [followWhen, setFollowWhen] = useState('')
  const [followTitle, setFollowTitle] = useState('')
  const [scheduling, setScheduling] = useState(false)

  const load = useCallback(async (id: string, markViewed = false) => {
    setLoading(true)
    try {
      if (markViewed) {
        await api(`/api/prospects/${id}`, { method: 'PATCH', body: JSON.stringify({ markViewed: true }) }).catch(() => {})
      }
      const d = await api<{ prospect: ProspectDetailRow }>(`/api/prospects/${id}`)
      setDetail(d.prospect)
    } catch {
      setDetail(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (candidateId) {
      setTab('profile')
      setNoteBody('')
      setNoteDate('')
      setFollowWhen('')
      setFollowTitle('')
      load(candidateId, true)
    } else {
      setDetail(null)
    }
  }, [candidateId, load])

  const refresh = useCallback(() => {
    if (candidateId) load(candidateId)
    onChanged()
  }, [candidateId, load, onChanged])

  async function setStage(stage: Stage, note?: string) {
    if (!detail || stage === detail.stage) return
    if (stage === 'archived' && !confirm('Archive this candidate? You can unarchive anytime.')) return
    try {
      await api(`/api/prospects/${detail.id}`, { method: 'PATCH', body: JSON.stringify({ stage, stageNote: note }) })
      refresh()
    } catch { /* surfaced by refresh */ }
  }

  async function addNote(kind: 'note' | 'contact') {
    if (!detail || noteBody.trim() === '') return
    setSavingNote(true)
    try {
      const contactedAt = noteDate ? new Date(`${noteDate}T12:00:00`).toISOString() : undefined
      await api(`/api/prospects/${detail.id}/notes`, {
        method: 'POST',
        body: JSON.stringify({ body: noteBody.trim(), kind, ...(contactedAt ? { contactedAt } : {}) }),
      })
      setNoteBody('')
      setNoteDate('')
      refresh()
    } catch { /* non-fatal */ } finally {
      setSavingNote(false)
    }
  }

  async function scheduleFollowUp() {
    if (!detail) return
    const title = followTitle.trim() || `Follow up with ${candidateDisplayName(detail).split(' ')[0]}`
    const when = followWhen.trim() || 'tomorrow 9am'
    const parsed = parseFollowUpWhen(when)
    if (!parsed.ok) {
      alert('Could not read that date — try "tomorrow 10am", "in 2 days" or "monday".')
      return
    }
    setScheduling(true)
    try {
      await api('/api/followups', {
        method: 'POST',
        body: JSON.stringify({ title, dueAt: parsed.date.toISOString(), prospectId: detail.id }),
      })
      setFollowTitle('')
      setFollowWhen('')
      refresh()
    } catch { /* non-fatal */ } finally {
      setScheduling(false)
    }
  }

  async function completeFollowUp(id: string, done: boolean) {
    try {
      await api(`/api/followups/${id}`, { method: 'PATCH', body: JSON.stringify({ done }) })
      refresh()
    } catch { /* non-fatal */ }
  }

  async function remove() {
    if (!detail) return
    if (!confirm(`Delete ${candidateDisplayName(detail)} and everything they submitted? This cannot be undone.`)) return
    try {
      await api(`/api/prospects/${detail.id}`, { method: 'DELETE' })
      onClose()
      onChanged()
    } catch { /* non-fatal */ }
  }

  const heat = detail ? heatFromLastContact(detail.lastContactedAt) : 'none'

  return (
    <Dialog open={!!candidateId} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-3xl max-h-[92vh] overflow-y-auto pb-0">
        {loading && !detail ? (
          <div className="py-16 flex justify-center text-[#94a3b8]"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : detail ? (
          <>
            <DialogHeader className="text-left">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <DialogTitle className="flex items-center gap-2 flex-wrap text-[18px]">
                    {candidateDisplayName(detail)}
                    <ChannelBadge channel={detail.channel} />
                    <HeatBadge heat={heat} />
                  </DialogTitle>
                  <DialogDescription className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>added {fmtEtDate(detail.createdAt)}</span>
                    {detail.submittedAt && <span>· submitted {fmtEtDate(detail.submittedAt)}</span>}
                    <span>· last viewed {relDaysEt(detail.lastViewedAt) ?? 'never'}</span>
                    <span>· last contacted {relDaysEt(detail.lastContactedAt) ?? 'never'}</span>
                  </DialogDescription>
                </div>
                <StageSelector stage={detail.stage} onPick={setStage} />
              </div>
            </DialogHeader>

            {/* Contact strip */}
            <div className="flex flex-wrap items-center gap-2">
              {detail.candidatePhone && (
                <a href={`tel:${detail.candidatePhone}`}
                  className="h-9 px-3.5 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-1.5 bg-[#E9F5EC] border border-[#CBE8D6] text-[#1E6B3C] hover:bg-[#d9f0de] transition-colors">
                  <Phone className="w-3.5 h-3.5" /> {detail.candidatePhone}
                </a>
              )}
              {detail.candidateEmail && (
                <a href={`mailto:${detail.candidateEmail}`}
                  className="h-9 px-3.5 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-1.5 bg-[#eff6ff] border border-[#bfdbfe] text-[#1d4ed8] hover:bg-[#e2edfb] transition-colors">
                  <Mail className="w-3.5 h-3.5" /> {detail.candidateEmail}
                </a>
              )}
              <span className="flex-1" />
              {detail.nextFollowUpAt && (
                <span className="h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 bg-[#fffbeb] border border-[#fde68a] text-[#92400e]"
                  title={`Follow-up due ${fmtEtDateTime(detail.nextFollowUpAt)}`}>
                  <Bell className="w-3.5 h-3.5" /> {fmtEtDate(detail.nextFollowUpAt)}
                </span>
              )}
              {detail.hasResume && (
                <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={() => window.open(`/api/prospects/${detail.id}/resume`, '_blank')}>
                  <Download className="w-3.5 h-3.5" /> Resume
                </Button>
              )}
            </div>

            {/* Tabs */}
            <div className="flex items-center gap-1 border-b border-[#eef1f6] -mx-1 px-1">
              <TabButton active={tab === 'profile'} onClick={() => setTab('profile')} icon={<UserRound className="w-3.5 h-3.5" />} label="Profile" />
              <TabButton active={tab === 'timeline'} onClick={() => setTab('timeline')} icon={<StickyNote className="w-3.5 h-3.5" />} label={`Timeline${detail.notes.length ? ` · ${detail.notes.length}` : ''}`} />
              <TabButton active={tab === 'history'} onClick={() => setTab('history')} icon={<History className="w-3.5 h-3.5" />} label="History" />
              <TabButton active={tab === 'followups'} onClick={() => setTab('followups')} icon={<CalendarClock className="w-3.5 h-3.5" />} label="Follow-ups" />
            </div>

            {tab === 'profile' && <ProfileTab detail={detail} />}
            {tab === 'timeline' && (
              <TimelineTab
                detail={detail}
                noteBody={noteBody} setNoteBody={setNoteBody}
                noteDate={noteDate} setNoteDate={setNoteDate}
                saving={savingNote} onAdd={addNote}
              />
            )}
            {tab === 'history' && <HistoryTab detail={detail} />}
            {tab === 'followups' && (
              <FollowUpsTab
                detail={detail}
                followTitle={followTitle} setFollowTitle={setFollowTitle}
                followWhen={followWhen} setFollowWhen={setFollowWhen}
                scheduling={scheduling} onSchedule={scheduleFollowUp}
                onComplete={completeFollowUp}
              />
            )}

            <DialogFooter className="flex !justify-between sm:!justify-between gap-2 flex-wrap sticky bottom-0 bg-white border-t border-[#eef1f6] pt-3 pb-4 -mx-6 px-6 rounded-b-lg shadow-[0_-8px_16px_-12px_rgba(15,23,42,0.18)]">
              <div className="flex items-center gap-2 flex-wrap">
                {detail.stage !== 'archived' ? (
                  <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={() => setStage('archived')}>
                    <Archive className="w-3.5 h-3.5" /> Archive
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={() => setStage('new')}>
                    <X className="w-3.5 h-3.5" /> Unarchive
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-2">
                <Button variant="ghost" size="sm" className="h-9 text-[#E5484D] hover:bg-[#FDEEEE] hover:text-[#C13A3E]" onClick={remove}>
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
                {detail.data && onSendChecklist && (
                  <Button size="sm" className="h-9 font-bold gap-1.5"
                    style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}
                    onClick={() => {
                      onSendChecklist({
                        name: candidateDisplayName(detail),
                        email: detail.candidateEmail ?? detail.data?.email ?? undefined,
                        specialty: specialtySummary(detail.data) || undefined,
                      })
                      onClose()
                    }}>
                    <CheckSquare className="w-3.5 h-3.5" /> Send skills checklist
                  </Button>
                )}
              </div>
            </DialogFooter>
          </>
        ) : (
          <div className="py-14 text-center text-[13px] text-[#94a3b8]">Candidate not found.</div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// ─── Stage selector ─────────────────────────────────────────────────

function StageSelector({ stage, onPick }: { stage: string; onPick: (s: Stage, note?: string) => void }) {
  const [open, setOpen] = useState(false)
  const current = isStage(stage) ? stage : 'new'
  const quickNext = QUICK_NEXT[current]
  return (
    <div className="relative shrink-0" data-stage-selector>
      <div className="flex items-center gap-1.5">
        {quickNext.map((s) => (
          <button key={s} type="button" onClick={() => onPick(s)}
            className="h-8 px-3 rounded-lg text-[11.5px] font-extrabold bg-[#1F7A44] text-white hover:bg-[#1E6B3C] transition-colors cursor-pointer">
            + {STAGE_LABELS[s]}
          </button>
        ))}
        <button type="button" onClick={() => setOpen(!open)}
          className={`h-8 px-3 rounded-lg text-[11.5px] font-extrabold border px-2.5 inline-flex items-center gap-1.5 cursor-pointer transition-colors ${STAGE_BADGE[current]}`}>
          {STAGE_LABELS[current]}
          <ChevronDown className="w-3.5 h-3.5" />
        </button>
      </div>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-10 z-20 w-44 rounded-2xl border border-[#e2e8f0] bg-white shadow-[0_16px_40px_rgba(15,23,42,0.14)] p-1.5">
            {STAGES.map((s) => (
              <button key={s} type="button"
                onClick={() => { setOpen(false); if (s !== current) onPick(s) }}
                className={`w-full text-left px-3 py-2 rounded-xl text-[12.5px] font-bold cursor-pointer transition-colors ${
                  s === current ? 'bg-[#E9F5EC] text-[#1E6B3C]' : 'text-[#334155] hover:bg-[#f1f5f9]'
                }`}>
                {s === current ? '✓ ' : ''}{STAGE_LABELS[s]}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

// ─── Badges ─────────────────────────────────────────────────────────

export function ChannelBadge({ channel }: { channel: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    primary: { label: 'Main link', cls: 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]' },
    linkedin: { label: 'LinkedIn', cls: 'bg-[#eff6ff] border-[#bfdbfe] text-[#1d4ed8]' },
    whatsapp: { label: 'WhatsApp', cls: 'bg-[#f0fdf4] border-[#bbf7d0] text-[#15803d]' },
    facebook: { label: 'Facebook', cls: 'bg-[#eff6ff] border-[#bfdbfe] text-[#1d4ed8]' },
    sms: { label: 'Text', cls: 'bg-[#f5f3ff] border-[#ddd6fe] text-[#5B21B6]' },
    email: { label: 'Email', cls: 'bg-[#fefce8] border-[#fde9a9] text-[#854d0e]' },
    other: { label: 'Other link', cls: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#475569]' },
    manual: { label: 'Manual', cls: 'bg-[#fff7ed] border-[#fed7aa] text-[#9a3412]' },
    earlier: { label: 'Earlier link', cls: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#94a3b8]' },
  }
  const m = map[channel] ?? map.other
  return (
    <span title={`Came from: ${m.label}`}
      className={`text-[9.5px] font-extrabold uppercase tracking-[0.6px] px-1.5 py-0.5 rounded-md border ${m.cls}`}>
      {m.label}
    </span>
  )
}

export function HeatBadge({ heat }: { heat: string }) {
  if (heat === 'none') return null
  const map: Record<string, { cls: string; icon: React.ReactNode; title: string }> = {
    hot: { cls: 'bg-[#FEF3C7] border-[#FDE9A9] text-[#B45309]', icon: <Flame className="w-3 h-3" />, title: 'Contacted within the last 7 days — hot until day 8' },
    warm: { cls: 'bg-[#FFF7ED] border-[#FED7AA] text-[#C2410C]', icon: <ThermometerSun className="w-3 h-3" />, title: 'Last contact 8–14 days ago — cold after day 15' },
    cold: { cls: 'bg-[#F0F9FF] border-[#BAE6FD] text-[#075985]', icon: <Snowflake className="w-3 h-3" />, title: 'Last contact 15+ days ago' },
  }
  const m = map[heat]
  if (!m) return null
  return (
    <span title={m.title}
      className={`text-[9.5px] font-extrabold uppercase tracking-[0.6px] px-1.5 py-0.5 rounded-md border inline-flex items-center gap-1 ${m.cls}`}>
      {m.icon}{HEAT_LABELS[heat as 'hot' | 'warm' | 'cold']}
    </span>
  )
}

function TabButton({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button type="button" onClick={onClick}
      className={`h-9 px-3 -mb-px text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer border-b-2 transition-colors ${
        active ? 'border-[#1F7A44] text-[#1E6B3C]' : 'border-transparent text-[#64748b] hover:text-[#334155]'
      }`}>
      {icon}{label}
    </button>
  )
}

// ─── Profile tab ────────────────────────────────────────────────────

function ProfileTab({ detail }: { detail: ProspectDetailRow }) {
  const d = detail.data
  return (
    <div className="space-y-3.5 pt-1">
      {detail.opens && detail.opens.total > 0 && (
        <div className="rounded-2xl border border-[#eaeef5] bg-[#f8fafc] px-4 py-3" data-testid="opened-from">
          <div className="text-[10.5px] font-extrabold uppercase tracking-[0.7px] text-[#334155] mb-1.5 flex items-center gap-1.5">
            <MapPin className="w-3.5 h-3.5 text-[#1F7A44]" /> Opened from
          </div>
          <div className="text-[12.5px] text-[#0f172a] font-medium leading-relaxed">
            {detail.opens.places.map((pl) => `${pl.label}${pl.count > 1 ? ` (${pl.count}×)` : ''}`).join(' · ')}
            <span className="text-[#94a3b8] font-normal">
              {' '}- {detail.opens.total} open{detail.opens.total === 1 ? '' : 's'}
              {detail.opens.firstAt ? `, first ${fmtEtDate(detail.opens.firstAt)}` : ''}
            </span>
          </div>
        </div>
      )}
      {detail.interest && (
        <div className="rounded-2xl border border-[#CBE8D6] bg-[#E9F5EC] px-4 py-3">
          <div className="text-[10.5px] font-extrabold uppercase tracking-[0.7px] text-[#1E6B3C] mb-1">Reaching out about</div>
          <div className="text-[13px] font-bold text-[#0E3B32]">{detail.interest}</div>
        </div>
      )}
      {d ? <ProspectDetailBody data={d} /> : (
        <div className="rounded-2xl border border-[#eaeef5] bg-[#f8fafc] px-4 py-5 text-center">
          <UserRound className="w-8 h-8 mx-auto text-[#CBE8D6] mb-2" />
          <div className="font-bold text-[13.5px] text-[#334155]">Profile not filled in yet</div>
          <p className="text-[12.5px] text-[#94a3b8] mt-1">Add what you know from the Timeline tab — or log a first contact.</p>
        </div>
      )}
    </div>
  )
}

function DetailBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[#eaeef5] bg-white px-4 py-3.5">
      <div className="text-[11px] font-extrabold uppercase tracking-[0.7px] text-[#334155] mb-2">{title}</div>
      {children}
    </div>
  )
}

function EmptyRow() {
  return <div className="text-[12.5px] text-[#94a3b8] font-medium">Not filled in yet</div>
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline gap-3 py-[3px]">
      <span className="text-[11.5px] font-semibold text-[#94a3b8] w-28 shrink-0">{k}</span>
      <span className="text-[13px] text-[#0f172a] font-medium min-w-0">{v}</span>
    </div>
  )
}

function ProspectDetailBody({ data: d }: { data: ProspectData }) {
  const a = d.availability as Availability | null | undefined
  const kv = (k: string, v?: string | null) => (v && v.trim() !== '' && v !== '—' ? <KV k={k} v={v} /> : null)

  const opportunityRows = [
    kv('Job titles', d.jobTitles),
    kv('Specialties', specialtySummary(d) || null),
    kv('Employment', d.employmentTypes?.length ? d.employmentTypes.join(', ') : null),
    kv('Work basis', d.workBasis && d.workBasis !== 'any' ? WORK_BASIS_LABELS[d.workBasis] : null),
    kv('Shifts', d.shifts?.length ? d.shifts.join(', ') : null),
    kv('Experience', d.experienceYears != null && d.experienceYears > 0 ? `${d.experienceYears} year${d.experienceYears === 1 ? '' : 's'}` : null),
    kv('Worked in', d.settingsWorkedIn?.length ? d.settingsWorkedIn.join(', ') : null),
  ].filter(Boolean)

  const payRows = [
    kv('Expectation', paySummary(d)),
    kv('Frequency', d.payFrequency ? PAY_FREQUENCY_LABELS[d.payFrequency] : null),
    kv('Flexible on pay', d.payNegotiable ? 'Yes' : null),
  ].filter(Boolean)

  const locationRows = [
    kv('Open to travel anywhere', d.openToTravelAnywhere ? 'Yes — if the pay is better' : null),
    kv('Preference', d.travelPreference ? TRAVEL_LABELS[d.travelPreference] : null),
    kv('Willing to work', locationsSummary(d)),
    kv('Can start', d.startDate ? fmtEtDate(new Date(d.startDate + 'T12:00:00')) : null),
  ].filter(Boolean)

  const contactRows = [
    d.email ? { icon: <Mail className="w-3.5 h-3.5" />, text: d.email } : null,
    d.phone ? { icon: <Phone className="w-3.5 h-3.5" />, text: d.phone } : null,
  ].filter(Boolean)

  return (
    <div className="space-y-3.5">
      {contactRows.length > 0 && (
        <DetailBlock title="Contact">
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            {contactRows.map((c, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 text-[12.5px] text-[#334155] font-medium">{c!.icon}{c!.text}</span>
            ))}
            {(d.bestContactMethod || d.bestTimeToConnect || d.timeZone) && (
              <span className="text-[12.5px] text-[#64748b] font-medium">
                {d.bestContactMethod ? `Prefers ${bestContactSummary(d)}` : ''}
                {d.bestContactMethod && (d.bestTimeToConnect || d.timeZone) ? ' · ' : ''}
                {d.bestTimeToConnect ? `Best time: ${d.bestTimeToConnect}` : ''}{d.bestTimeToConnect && d.timeZone ? ' · ' : ''}{d.timeZone ?? ''}
              </span>
            )}
          </div>
        </DetailBlock>
      )}
      <DetailBlock title="The opportunity">
        {opportunityRows.length > 0 ? opportunityRows : <EmptyRow />}
      </DetailBlock>
      <DetailBlock title="Compensation">
        {payRows.length > 0 ? payRows : <EmptyRow />}
      </DetailBlock>
      <DetailBlock title="Locations">
        {locationRows.length > 0 ? locationRows : <EmptyRow />}
      </DetailBlock>
      <DetailBlock title="Availability">
        {a && availabilitySummary(a) && (
          <div className="mb-3 inline-block text-[12.5px] font-bold text-[#0E3B32] bg-[#E9F5EC] border border-[#CBE8D6] rounded-xl px-3 py-2">
            {availabilitySummary(a)}
          </div>
        )}
        {(a?.weeks ?? []).map((w, i) => (
          <div key={i} className="flex items-center gap-2 flex-wrap mb-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#64748b] w-16 shrink-0">
              {a?.mode === 'fixed' ? 'Weekly' : `Week ${String.fromCharCode(65 + i)}`}
            </span>
            <span className="text-[11.5px] font-bold text-[#334155] capitalize">{w.shift}{w.window ? ` (${w.window})` : ''}</span>
            <div className="flex gap-1 flex-wrap">
              {w.days.map((s, j) => (
                <span key={j} title={s} className={`w-8 h-7 rounded-md inline-flex items-center justify-center text-[10px] font-extrabold border ${
                  s === 'work_day' || s === 'work_night'
                    ? 'bg-[#0E3B32] border-[#0E3B32] text-white'
                    : s === 'off'
                      ? 'bg-[#f1f5f9] border-[#e2e8f0] text-[#94a3b8]'
                      : 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]'
                }`}>{DAY_LABELS[j][0]}</span>
              ))}
            </div>
          </div>
        ))}
        {a?.openToExtraShifts && <div className="text-[12px] font-semibold text-[#1E6B3C]">Open to extra shifts on days off</div>}
        {a?.timeOffNotes && <KV k="Schedule notes" v={a.timeOffNotes} />}
        {!a && <EmptyRow />}
      </DetailBlock>
      {d.notes && (
        <DetailBlock title="What matters to them">
          <p className="text-[13px] text-[#334155] leading-relaxed whitespace-pre-wrap">{d.notes}</p>
        </DetailBlock>
      )}
    </div>
  )
}

// ─── Timeline tab ───────────────────────────────────────────────────

function TimelineTab({ detail, noteBody, setNoteBody, noteDate, setNoteDate, saving, onAdd }: {
  detail: ProspectDetailRow
  noteBody: string
  setNoteBody: (v: string) => void
  noteDate: string
  setNoteDate: (v: string) => void
  saving: boolean
  onAdd: (kind: 'note' | 'contact') => void
}) {
  // group notes by ET day, newest first
  const groups = useMemo(() => {
    const m = new Map<string, typeof detail.notes>()
    for (const n of [...detail.notes].sort((a, b) => (a.contactedAt < b.contactedAt ? 1 : -1))) {
      const key = n.contactedAt.slice(0, 10)
      m.set(key, [...(m.get(key) ?? []), n])
    }
    return [...m.entries()]
  }, [detail.notes])

  return (
    <div className="pt-1 space-y-4">
      {/* Composer */}
      <div className="rounded-2xl border border-[#eaeef5] bg-[#f8fafc] p-3.5">
        <textarea value={noteBody} onChange={(e) => setNoteBody(e.target.value)} rows={2} maxLength={4000}
          placeholder="Log a contact or add a remark — e.g. 'Spoke with Krystal, wants travel LPN near Zanesville, call back Thursday.'"
          className="w-full rounded-xl border border-[#d8dee9] px-3.5 py-2.5 text-[13px] outline-none focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] resize-none bg-white" />
        <div className="flex items-center gap-2 mt-2.5 flex-wrap">
          <Button size="sm" className="h-9 font-bold gap-1.5" disabled={saving || !noteBody.trim()}
            style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }} onClick={() => onAdd('contact')}>
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Phone className="w-3.5 h-3.5" />}
            Log contact
          </Button>
          <span className="text-[10.5px] text-[#94a3b8]">·</span>
          <Button size="sm" variant="outline" className="h-9 font-bold gap-1.5" disabled={saving || !noteBody.trim()} onClick={() => onAdd('note')}>
            <StickyNote className="w-3.5 h-3.5" /> Just a note
          </Button>
          <span className="flex-1" />
          <input type="date" value={noteDate} onChange={(e) => setNoteDate(e.target.value)} title="Backdate this entry (optional)"
            className="h-9 rounded-xl border border-[#d8dee9] bg-white px-2.5 text-[12px] font-semibold text-[#334155] outline-none focus:border-[#1F7A44]" />
        </div>
        <p className="text-[11px] text-[#94a3b8] mt-2">
          Logging a contact refreshes the lead heat (hot = contacted in the last 7 days) and marks <b>last contacted</b>.
        </p>
      </div>

      {/* Timeline */}
      {groups.length === 0 ? (
        <div className="text-center py-8">
          <Clock className="w-8 h-8 mx-auto text-[#CBE8D6] mb-2" />
          <div className="font-bold text-[13.5px] text-[#334155]">No history yet</div>
          <p className="text-[12.5px] text-[#94a3b8] mt-1">Every call, text and remark lands here as a dated timeline entry.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(([day, notes]) => (
            <div key={day} data-testid="timeline-day">
              <div className="text-[11px] font-extrabold uppercase tracking-[0.7px] text-[#94a3b8] mb-2 sticky -top-1 bg-white/95 backdrop-blur py-1 z-[1]">
                {fmtEtDate(new Date(`${day}T12:00:00`))}
              </div>
              <div className="space-y-2">
                {notes.map((n) => <TimelineEntry key={n.id} note={n} />)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function TimelineEntry({ note }: { note: ProspectDetailRow['notes'][number] }) {
  const isContact = note.kind === 'contact'
  const isStage = note.kind === 'stage'
  const isSystem = note.kind === 'system'
  return (
    <div className={`flex gap-3 rounded-2xl border px-3.5 py-2.5 ${
      isContact ? 'border-[#CBE8D6] bg-[#f4fbf6]'
      : isStage ? 'border-[#e2e8f0] bg-[#f8fafc]'
      : isSystem ? 'border-dashed border-[#e2e8f0] bg-white'
      : 'border-[#eaeef5] bg-white'
    }`}>
      <div className={`w-7 h-7 rounded-xl inline-flex items-center justify-center shrink-0 ${
        isContact ? 'bg-[#1F7A44] text-white' : isStage ? 'bg-[#f1f5f9] text-[#475569]' : 'bg-[#f1f5f9] text-[#94a3b8]'
      }`}>
        {isContact ? <Phone className="w-3.5 h-3.5" /> : isStage ? <History className="w-3.5 h-3.5" /> : <StickyNote className="w-3.5 h-3.5" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className={`text-[11px] font-extrabold uppercase tracking-wide ${isContact ? 'text-[#1E6B3C]' : 'text-[#64748b]'}`}>
            {isContact ? 'Contacted' : isStage ? 'Stage change' : isSystem ? 'Update' : 'Note'}
          </span>
          <span className="text-[11px] text-[#94a3b8]">{fmtEtDateTime(note.contactedAt)}</span>
        </div>
        <p className="text-[13px] text-[#0f172a] font-medium mt-1 leading-relaxed whitespace-pre-wrap">{note.body}</p>
      </div>
    </div>
  )
}

// ─── History tab ────────────────────────────────────────────────────

function HistoryTab({ detail }: { detail: ProspectDetailRow }) {
  const h = detail.stageHistory
  if (h.length === 0) {
    return (
      <div className="py-8 text-center">
        <History className="w-8 h-8 mx-auto text-[#CBE8D6] mb-2" />
        <div className="font-bold text-[13.5px] text-[#334155]">No stage changes yet</div>
        <p className="text-[12.5px] text-[#94a3b8] mt-1">
          Move them along — Interested → Submitted → Interview → Offered. Every move is recorded here, including rejections at any point.
        </p>
      </div>
    )
  }
  return (
    <div className="pt-1">
      <div className="rounded-2xl border border-[#eaeef5] bg-white divide-y divide-[#eef1f6]">
        {h.map((row, i) => (
          <div key={row.id} className="flex items-center gap-3 px-4 py-3">
            <span className="w-6 text-[11px] font-extrabold text-[#cbd5e1] text-center shrink-0">{h.length - i}</span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-bold text-[#0f172a] flex items-center gap-1.5 flex-wrap">
                {row.fromStage && (
                  <>
                    <span className="text-[#64748b] font-semibold">{STAGE_LABELS[row.fromStage as Stage] ?? row.fromStage}</span>
                    <span className="text-[#94a3b8]">→</span>
                  </>
                )}
                <StagePill stage={row.toStage} />
              </div>
              {row.note && <div className="text-[12px] text-[#64748b] mt-0.5">{row.note}</div>}
            </div>
            <span className="text-[11px] text-[#94a3b8] shrink-0">{fmtEtDateTime(row.createdAt)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function StagePill({ stage }: { stage: string }) {
  const s = isStage(stage) ? stage : 'new'
  return (
    <span className={`text-[10.5px] font-extrabold uppercase tracking-wide px-2 py-0.5 rounded-full border ${STAGE_BADGE[s]}`}>
      {STAGE_LABELS[s]}
    </span>
  )
}

// ─── Follow-ups tab ─────────────────────────────────────────────────

function FollowUpsTab({ detail, followTitle, setFollowTitle, followWhen, setFollowWhen, scheduling, onSchedule, onComplete }: {
  detail: ProspectDetailRow
  followTitle: string
  setFollowTitle: (v: string) => void
  followWhen: string
  setFollowWhen: (v: string) => void
  scheduling: boolean
  onSchedule: () => void
  onComplete: (id: string, done: boolean) => void
}) {
  const open = detail.followUps
  return (
    <div className="pt-1 space-y-4">
      <div className="rounded-2xl border border-[#eaeef5] bg-[#f8fafc] p-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input value={followTitle} onChange={(e) => setFollowTitle(e.target.value)} placeholder="What's the follow-up? (optional)"
            className="h-10 rounded-xl border border-[#d8dee9] px-3.5 text-[13px] bg-white outline-none focus:border-[#1F7A44]" maxLength={200} />
          <input value={followWhen} onChange={(e) => setFollowWhen(e.target.value)}
            placeholder='When? e.g. "tomorrow 10am", "in 2 days", "monday"'
            className="h-10 rounded-xl border border-[#d8dee9] px-3.5 text-[13px] bg-white outline-none focus:border-[#1F7A44]" maxLength={120}
            data-testid="followup-when" />
        </div>
        <div className="flex items-center gap-1.5 mt-2.5 flex-wrap">
          {['tomorrow 10am', 'in 2 days', 'next monday', 'next week'].map((w) => (
            <button key={w} type="button" onClick={() => setFollowWhen(w)}
              className="h-8 px-3 rounded-lg border border-[#e2e8f0] bg-white text-[11.5px] font-bold text-[#64748b] hover:border-[#9DDBB6] hover:text-[#1E6B3C] transition-colors cursor-pointer">
              {w}
            </button>
          ))}
          <span className="flex-1" />
          <Button size="sm" className="h-9 font-bold gap-1.5" disabled={scheduling} onClick={onSchedule}
            style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }} data-testid="followup-add">
            {scheduling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />}
            Schedule
          </Button>
        </div>
        <p className="text-[11px] text-[#94a3b8] mt-2">
          Shows up on your calendar, in Today&apos;s TO-DO and in the bell — all on Eastern Time.
        </p>
      </div>

      {open.length === 0 ? (
        <div className="text-center py-6">
          <Bell className="w-8 h-8 mx-auto text-[#CBE8D6] mb-2" />
          <div className="font-bold text-[13.5px] text-[#334155]">Nothing scheduled</div>
          <p className="text-[12.5px] text-[#94a3b8] mt-1">e.g. candidate asked you to call in 2 days? Schedule it above and it lands in your Today TO-DO.</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-[#eaeef5] bg-white divide-y divide-[#eef1f6]">
          {open.map((f) => {
            const past = new Date(f.dueAt) < new Date()
            return (
              <div key={f.id} className="flex items-center gap-3 px-4 py-3">
                <button type="button" onClick={() => onComplete(f.id, true)} title="Mark done"
                  className="w-6 h-6 rounded-lg border-2 border-[#CBE8D6] hover:border-[#1F7A44] hover:bg-[#E9F5EC] transition-colors cursor-pointer shrink-0"
                  data-testid="followup-done" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-bold text-[#0f172a]">{f.title}</div>
                  <div className={`text-[11.5px] font-semibold ${past ? 'text-[#B4222A]' : 'text-[#64748b]'}`}>
                    {past ? 'overdue · ' : ''}{fmtEtDateTime(f.dueAt)}
                  </div>
                </div>
                {past && <span className="text-[10px] font-extrabold uppercase tracking-wide bg-[#FDEEEE] border border-[#F5C9CA] text-[#B4222A] px-2 py-0.5 rounded-md">overdue</span>}
              </div>
            )
          })}
        </div>
      )}
      <p className="text-[11px] text-[#94a3b8] flex items-center gap-1.5">
        <Paperclip className="w-3.5 h-3.5" /> Completed follow-ups move off this list automatically.
      </p>
    </div>
  )
}
