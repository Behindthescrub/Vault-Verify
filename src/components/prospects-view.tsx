'use client'

// Recruiter-side Prospects — the proactive candidate-pipeline channel.
// A recruiter creates a record, shares the token link (copy / WhatsApp /
// LinkedIn / email), and the candidate submits a career-preferences
// profile with no account. Pipeline: created → sent → viewed →
// submitted → contacted (+ archived). Internal remarks stay private.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/client-api'
import {
  PAY_TYPE_LABELS, PAY_FREQUENCY_LABELS, WORK_BASIS_LABELS, TRAVEL_LABELS,
  DAY_LABELS, prospectName, paySummary, locationsSummary, availabilitySummary,
  type ProspectData, type Availability,
} from '@/lib/prospect'
import {
  Archive, CheckSquare, Copy, Download, Eye, Link2, Loader2, Mail, Phone,
  Plus, Search, Send, Trash2, UserPlus, UserRound, X,
} from 'lucide-react'

type ProspectRow = {
  id: string
  token: string
  label: string | null
  candidateName: string | null
  candidateEmail: string | null
  candidatePhone: string | null
  interest: string | null
  remarks: string
  status: string
  data: ProspectData | null
  hasResume: boolean
  resumeFilename: string | null
  resumeSize: number | null
  submittedAt: string | null
  createdAt: string
}

type Props = {
  onSendChecklist: (candidate: { name: string; email?: string; specialty?: string }) => void
}

const STATUS_ORDER = ['all', 'awaiting', 'viewed', 'submitted', 'contacted', 'archived']
const STATUS_LABELS: Record<string, string> = {
  all: 'All', awaiting: 'Awaiting', viewed: 'Viewed', submitted: 'Submitted', contacted: 'Contacted', archived: 'Archived',
}

function matchesFilter(p: ProspectRow, filter: string): boolean {
  switch (filter) {
    case 'awaiting': return ['created', 'sent'].includes(p.status)
    case 'viewed': return p.status === 'viewed'
    case 'submitted': return p.status === 'submitted'
    case 'contacted': return ['contacted'].includes(p.status)
    case 'archived': return p.status === 'archived'
    default: return true
  }
}

export function ProspectsView({ onSendChecklist }: Props) {
  const [items, setItems] = useState<ProspectRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [copied, setCopied] = useState<string | null>(null)

  const [newOpen, setNewOpen] = useState(false)
  const [nName, setNName] = useState('')
  const [nEmail, setNEmail] = useState('')
  const [nPhone, setNPhone] = useState('')
  const [nInterest, setNInterest] = useState('')
  const [nRemarks, setNRemarks] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')

  const [detail, setDetail] = useState<ProspectRow | null>(null)

  const refresh = useCallback(async () => {
    try {
      const d = await api<{ prospects: ProspectRow[] }>('/api/prospects')
      setItems(d.prospects)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load prospects')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  // keep the open detail dialog fresh with the latest data
  useEffect(() => {
    if (!detail) return
    const fresh = items.find((p) => p.id === detail.id)
    if (fresh && fresh !== detail) setDetail(fresh)
    if (!fresh) setDetail(null)
  }, [items, detail])

  const stats = useMemo(() => ({
    total: items.length,
    awaiting: items.filter((p) => ['created', 'sent', 'viewed'].includes(p.status)).length,
    submitted: items.filter((p) => ['submitted', 'contacted'].includes(p.status)).length,
  }), [items])

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items
      .filter((p) => matchesFilter(p, filter))
      .filter((p) => {
        if (!q) return true
        const hay = [
          p.candidateName, p.label, p.interest, p.remarks,
          p.data?.specialty, p.data?.jobTitles,
          ...(p.data?.locations ?? []).map((l) => `${l.city} ${l.state}`),
        ].filter(Boolean).join(' ').toLowerCase()
        return hay.includes(q)
      })
  }, [items, filter, query])

  function openNew() {
    setNewOpen(true); setNName(''); setNEmail(''); setNPhone(''); setNInterest(''); setNRemarks(''); setCreateError('')
  }

  async function create() {
    if (nRemarks.trim().length < 3) {
      setCreateError('Add internal remarks — why are you adding this prospect? (This stays private to you.)')
      return
    }
    setCreating(true); setCreateError('')
    try {
      await api('/api/prospects', {
        method: 'POST',
        body: JSON.stringify({
          candidateName: nName.trim() || undefined,
          candidateEmail: nEmail.trim() || undefined,
          candidatePhone: nPhone.trim() || undefined,
          interest: nInterest.trim() || undefined,
          remarks: nRemarks.trim(),
        }),
      })
      setNewOpen(false)
      await refresh()
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : 'Failed to create')
    } finally {
      setCreating(false)
    }
  }

  async function copyLink(p: ProspectRow, markSent = true) {
    const link = `${window.location.origin}/?p=${p.token}`
    try {
      await navigator.clipboard.writeText(link)
      setCopied(p.id)
      setTimeout(() => setCopied(null), 1800)
    } catch { /* clipboard blocked — link still shown in detail */ }
    if (markSent && p.status === 'created') {
      await api(`/api/prospects/${p.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'sent' }) }).catch(() => {})
      refresh()
    }
  }

  async function patch(p: ProspectRow, body: Record<string, unknown>) {
    try {
      await api(`/api/prospects/${p.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      await refresh()
    } catch { /* non-fatal */ }
  }

  async function remove(p: ProspectRow) {
    if (!confirm(`Delete this prospect${p.candidateName ? ` (${p.candidateName})` : ''} and everything they submitted? This cannot be undone.`)) return
    try {
      await api(`/api/prospects/${p.id}`, { method: 'DELETE' })
      setDetail(null)
      await refresh()
    } catch { /* surfaced by refresh */ }
  }

  return (
    <div className="max-w-[1100px] mx-auto">
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[#0f172a] flex items-center gap-2.5">
            <UserPlus className="w-6 h-6 text-[#1F7A44]" /> Prospects
          </h1>
          <p className="text-[13px] text-[#64748b] mt-1">
            {stats.total} prospects · {stats.awaiting} awaiting profile · {stats.submitted} submitted — we don&apos;t cold call
          </p>
        </div>
        <Button onClick={openNew} className="h-11 font-bold gap-2"
          style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)', boxShadow: '0 4px 14px rgba(31,122,68,0.30)' }}>
          <Plus className="w-4 h-4" /> New prospect
        </Button>
      </div>

      {error && (
        <div className="mb-4 text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{error}</div>
      )}

      {/* Filter bar */}
      <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 px-4 sm:px-5 py-3 border-b border-[#eef1f6] bg-[#f8fafc]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, specialty, remarks, city…" className="h-10 pl-9" />
          </div>
          <div className="flex items-center gap-1 flex-wrap">
            {STATUS_ORDER.map((s) => (
              <button key={s} type="button" onClick={() => setFilter(s)}
                className={`h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer transition-colors border ${
                  filter === s ? 'bg-[#1F7A44] text-white border-[#1F7A44]' : 'bg-white border-[#d8dee9] text-[#64748b] hover:border-[#b8c2d4]'
                }`}>{STATUS_LABELS[s]}</button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center text-[#94a3b8]"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : visible.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <UserRound className="w-10 h-10 mx-auto text-[#CBE8D6] mb-3" />
            <div className="font-bold text-[15px] text-[#334155]">
              {items.length === 0 ? 'No prospects yet' : 'Nothing matches this filter'}
            </div>
            <p className="text-[13px] text-[#94a3b8] mt-1 max-w-md mx-auto leading-relaxed">
              {items.length === 0
                ? 'Instead of cold calling, create a prospect and send them a link. They tell you what they actually want — you reach out only when something matches.'
                : 'Try a different status filter or clear the search.'}
            </p>
            {items.length === 0 && (
              <Button onClick={openNew} className="mt-4 font-bold gap-2 h-10"
                style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
                <Plus className="w-4 h-4" /> Create one now
              </Button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#eef1f6]">
            {visible.map((p) => {
              const name = prospectName(p) || p.label || 'Unknown candidate'
              const d = p.data
              return (
                <div key={p.id} className={`px-4 sm:px-6 py-4 hover:bg-[#f8fafc] transition-colors ${p.status === 'archived' ? 'opacity-60' : ''}`}>
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setDetail(p)}>
                      <div className="font-bold text-[14px] text-[#0f172a] truncate flex items-center gap-2">
                        {name}
                        {p.interest && <span className="text-[11px] font-bold text-[#1F7A44] truncate">· {p.interest}</span>}
                      </div>
                      <div className="text-[12px] text-[#94a3b8] mt-1 flex flex-wrap gap-x-2 gap-y-1 leading-relaxed">
                        {d?.specialty && <span className="font-semibold text-[#64748b]">{d.specialty}</span>}
                        {d && paySummary(d) && <span>· {paySummary(d)}</span>}
                        {d && locationsSummary(d) && <span>· {locationsSummary(d)}</span>}
                        {p.hasResume && <span className="text-[#2E9E5B] font-semibold">· resume attached</span>}
                      </div>
                      {d?.availability && availabilitySummary(d.availability) && (
                        <div className="text-[11.5px] text-[#0E3B32] bg-[#E9F5EC] border border-[#CBE8D6] rounded-lg px-2.5 py-1 mt-1.5 inline-block font-semibold">
                          {availabilitySummary(d.availability)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <ProspectStatusChip status={p.status} />
                      <Button variant="ghost" size="sm" className="h-9 gap-1.5" title="Copy the candidate link to share" onClick={() => copyLink(p)}>
                        {copied === p.id ? <Copy className="w-3.5 h-3.5 text-[#2E9E5B]" /> : <Link2 className="w-3.5 h-3.5" />}
                        {copied === p.id ? 'Copied' : 'Link'}
                      </Button>
                      <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={() => setDetail(p)}>
                        <Eye className="w-3.5 h-3.5" /> View
                      </Button>
                      {p.hasResume && (
                        <Button variant="ghost" size="sm" className="h-9 gap-1.5" title={p.resumeFilename ?? 'Resume'}
                          onClick={() => { window.open(`/api/prospects/${p.id}/resume`, '_blank') }}>
                          <Download className="w-3.5 h-3.5" /> Resume
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* ===== New prospect dialog ===== */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><UserPlus className="w-4 h-4 text-[#1F7A44]" /> New prospect</DialogTitle>
            <DialogDescription>
              Create the record, then share the link — the candidate fills in what they want, no account needed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Candidate name (optional)</Label>
                <Input value={nName} onChange={(e) => setNName(e.target.value)} placeholder="Jordan Miles" className="h-10 mt-1.5" maxLength={120} />
              </div>
              <div>
                <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Reaching out about (optional)</Label>
                <Input value={nInterest} onChange={(e) => setNInterest(e.target.value)} placeholder="ICU RN travel contracts" className="h-10 mt-1.5" maxLength={160} />
              </div>
              <div>
                <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Email if known (optional)</Label>
                <Input type="email" value={nEmail} onChange={(e) => setNEmail(e.target.value)} placeholder="jordan@email.com" className="h-10 mt-1.5" maxLength={160} />
              </div>
              <div>
                <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Phone if known (optional)</Label>
                <Input value={nPhone} onChange={(e) => setNPhone(e.target.value)} placeholder="(555) 555-5555" className="h-10 mt-1.5" maxLength={40} />
              </div>
            </div>
            <div>
              <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Internal remarks *</Label>
              <textarea value={nRemarks} onChange={(e) => setNRemarks(e.target.value)} rows={3} maxLength={4000}
                placeholder="Why are you adding this prospect? e.g. Met through LinkedIn — looking for ICU travel opportunities in 2 months. Do not call during shifts."
                className="w-full mt-1.5 rounded-xl border border-[#d8dee9] px-3.5 py-2.5 text-[14px] outline-none focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] resize-none" />
              <p className="text-[11.5px] text-[#94a3b8] mt-1.5">
                Private to you — the candidate never sees this. Shown in the prospect detail view.
              </p>
            </div>
            {createError && <div className="text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{createError}</div>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNewOpen(false)}>Cancel</Button>
            <Button onClick={create} disabled={creating} className="font-bold gap-2"
              style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Create prospect
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ===== Detail dialog ===== */}
      <Dialog open={!!detail} onOpenChange={(o) => { if (!o) setDetail(null) }}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto pb-0">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 flex-wrap">
                  {prospectName(detail) || detail.label || 'Prospect'}
                  <ProspectStatusChip status={detail.status} />
                </DialogTitle>
                <DialogDescription>
                  {detail.interest ? `Reaching out about: ${detail.interest} · ` : ''}
                  created {new Date(detail.createdAt).toLocaleDateString()}
                  {detail.submittedAt ? ` · submitted ${new Date(detail.submittedAt).toLocaleDateString()}` : ''}
                </DialogDescription>
              </DialogHeader>

              {detail.data ? (
                <ProspectDetailBody p={detail} />
              ) : (
                <div className="rounded-2xl border border-[#eaeef5] bg-[#f8fafc] px-4 py-5 text-center">
                  <UserRound className="w-8 h-8 mx-auto text-[#CBE8D6] mb-2" />
                  <div className="font-bold text-[13.5px] text-[#334155]">Profile not submitted yet</div>
                  <p className="text-[12.5px] text-[#94a3b8] mt-1">
                    Share the link — the candidate fills in their preferences on their own time.
                  </p>
                  <div className="mt-3.5 flex items-center justify-center gap-2">
                    <code className="text-[11px] bg-white border border-[#e2e7f0] rounded-lg px-2.5 py-1.5 break-all text-[#334155]">
                      {typeof window !== 'undefined' ? `${window.location.origin}/?p=${detail.token}` : ''}
                    </code>
                    <Button variant="ghost" size="sm" className="h-9 shrink-0" onClick={() => copyLink(detail)}>
                      <Copy className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                  <div className="mt-3 text-[11.5px] text-[#94a3b8]">
                    Works great pasted into a LinkedIn or WhatsApp message — even better than a cold call.
                  </div>
                </div>
              )}

              {/* Internal remarks — private */}
              <div className="mt-4 rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3.5">
                <div className="text-[11px] font-extrabold uppercase tracking-[0.7px] text-[#92400e]">
                  Internal remarks — private, never shown to the candidate
                </div>
                <p className="text-[12.5px] text-[#78350f] mt-1.5 leading-relaxed whitespace-pre-wrap">{detail.remarks}</p>
              </div>

              <DialogFooter className="flex !justify-between sm:!justify-between gap-2 flex-wrap sticky bottom-0 bg-white border-t border-[#eef1f6] pt-3 pb-4 -mx-6 px-6 rounded-b-lg shadow-[0_-8px_16px_-12px_rgba(15,23,42,0.18)]">
                <div className="flex items-center gap-2 flex-wrap">
                  <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={() => copyLink(detail)}>
                    <Link2 className="w-3.5 h-3.5" /> {copied === detail.id ? 'Copied!' : 'Copy link'}
                  </Button>
                  {detail.hasResume && (
                    <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={() => window.open(`/api/prospects/${detail.id}/resume`, '_blank')}>
                      <Download className="w-3.5 h-3.5" /> Resume
                    </Button>
                  )}
                  {['submitted'].includes(detail.status) && (
                    <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={() => patch(detail, { status: 'contacted' })}>
                      <Send className="w-3.5 h-3.5" /> Mark contacted
                    </Button>
                  )}
                  {detail.status !== 'archived' ? (
                    <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={() => patch(detail, { status: 'archived' })}>
                      <Archive className="w-3.5 h-3.5" /> Archive
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" className="h-9 gap-1.5" onClick={() => patch(detail, { status: 'submitted' })}>
                      <X className="w-3.5 h-3.5" /> Unarchive
                    </Button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" className="h-9 text-[#E5484D] hover:bg-[#FDEEEE] hover:text-[#C13A3E]" onClick={() => remove(detail)}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                  {detail.data && (
                    <Button size="sm" className="h-9 font-bold gap-1.5"
                      style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}
                      onClick={() => {
                        const name = prospectName(detail)
                        onSendChecklist({
                          name,
                          email: detail.candidateEmail ?? detail.data?.email ?? undefined,
                          specialty: detail.data?.specialty ?? undefined,
                        })
                        setDetail(null)
                      }}>
                      <CheckSquare className="w-3.5 h-3.5" /> Send skills checklist
                    </Button>
                  )}
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ─── Status chip ────────────────────────────────────────────────────

function ProspectStatusChip({ status }: { status: string }) {
  const map: Record<string, { text: string; cls: string }> = {
    created: { text: 'Link created', cls: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#64748b]' },
    sent: { text: 'Sent', cls: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#64748b]' },
    viewed: { text: 'Viewed', cls: 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]' },
    submitted: { text: 'Submitted', cls: 'bg-[#DFF2E3] border-[#BFE3CE] text-[#2E7D4F]' },
    contacted: { text: 'Contacted', cls: 'bg-[#DFF2E3] border-[#BFE3CE] text-[#2E7D4F]' },
    archived: { text: 'Archived', cls: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#94a3b8]' },
  }
  const m = map[status] ?? map.created
  return (
    <span className={`text-[10.5px] font-bold tracking-[0.4px] uppercase px-2 py-1 rounded-full border ${m.cls}`}>
      {m.text}
    </span>
  )
}

// ─── Submitted profile detail ───────────────────────────────────────

function ProspectDetailBody({ p }: { p: ProspectRow }) {
  const d = p.data!
  const a = d.availability as Availability | null | undefined

  // Collapse rows the candidate left blank — only show what they told us.
  const kv = (k: string, v?: string | null) =>
    v && v.trim() !== '' && v !== '—' ? <KV k={k} v={v} /> : null

  const opportunityRows = [
    kv('Job titles', d.jobTitles),
    kv('Specialty', d.specialty),
    kv('Employment', d.employmentTypes?.length ? d.employmentTypes.join(', ') : null),
    kv('Work basis', d.workBasis && d.workBasis !== 'any' ? WORK_BASIS_LABELS[d.workBasis] : null),
    kv('Shifts', d.shifts?.length ? d.shifts.join(', ') : null),
    kv('Experience', d.experienceYears != null && d.experienceYears > 0 ? `${d.experienceYears} year${d.experienceYears === 1 ? '' : 's'}` : null),
    kv('Worked in', d.settingsWorkedIn?.length ? d.settingsWorkedIn.join(', ') : null),
  ].filter(Boolean)

  const payRows = [
    kv('Range', paySummary(d)),
    kv('Pay type', d.payType ? PAY_TYPE_LABELS[d.payType] : null),
    kv('Frequency', d.payFrequency ? PAY_FREQUENCY_LABELS[d.payFrequency] : null),
    kv('Flexible on pay', d.payNegotiable ? 'Yes' : null),
  ].filter(Boolean)

  const locationRows = [
    kv('Preference', d.travelPreference ? TRAVEL_LABELS[d.travelPreference] : null),
    kv('Willing to work', locationsSummary(d)),
    kv('Can start', d.startDate ? new Date(d.startDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : null),
  ].filter(Boolean)

  const contactRows = [
    d.email ? { icon: <Mail className="w-3.5 h-3.5" />, text: d.email } : null,
    d.phone ? { icon: <Phone className="w-3.5 h-3.5" />, text: d.phone } : null,
  ].filter(Boolean)

  return (
    <div className="space-y-4">
      {/* Contact */}
      <DetailBlock title="Contact">
        <div className="text-[13px] text-[#0f172a] font-semibold">
          {d.bestTimeToConnect ? <span className="text-[#64748b] font-medium">Best time: {d.bestTimeToConnect}</span> : null}
          {d.timeZone ? <span className="text-[#64748b] font-medium">{d.bestTimeToConnect ? ' · ' : ''}{d.timeZone}</span> : null}
          {!d.bestTimeToConnect && !d.timeZone && !contactRows.length && <span className="text-[#94a3b8] font-medium">Not provided</span>}
        </div>
        {contactRows.length > 0 && (
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-1.5">
            {contactRows.map((c, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 text-[12.5px] text-[#334155] font-medium">{c!.icon}{c!.text}</span>
            ))}
          </div>
        )}
      </DetailBlock>

      {/* Opportunity */}
      <DetailBlock title="The opportunity">
        {opportunityRows.length > 0 ? opportunityRows : <EmptyRow />}
      </DetailBlock>

      {/* Pay */}
      <DetailBlock title="Compensation">
        {payRows.length > 0 ? payRows : <EmptyRow />}
      </DetailBlock>

      {/* Locations */}
      <DetailBlock title="Locations">
        {locationRows.length > 0 ? locationRows : <EmptyRow />}
      </DetailBlock>

      {/* Availability */}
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
        {a?.openToExtraShifts && (
          <div className="text-[12px] font-semibold text-[#1E6B3C]">Open to extra shifts on days off</div>
        )}
        {a?.timeOffNotes && <KV k="Schedule notes" v={a.timeOffNotes} />}
      </DetailBlock>

      {/* Notes */}
      {(d.notes || a?.timeOffNotes) && d.notes && (
        <DetailBlock title="What matters to them">
          <p className="text-[13px] text-[#334155] leading-relaxed whitespace-pre-wrap">{d.notes}</p>
        </DetailBlock>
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
  return <div className="text-[12.5px] text-[#94a3b8] font-medium">Not filled in by the candidate</div>
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex items-baseline gap-3 py-[3px]">
      <span className="text-[11.5px] font-semibold text-[#94a3b8] w-28 shrink-0">{k}</span>
      <span className="text-[13px] text-[#0f172a] font-medium min-w-0">{v}</span>
    </div>
  )
}
