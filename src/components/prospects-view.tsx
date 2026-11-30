'use client'

// Recruiter-side "My candidates" — the proactive candidate-pipeline channel.
// ONE reusable share link (copy / WhatsApp / SMS / email): every candidate
// who opens it fills the same quick form separately and lands here as their
// own row. The recruiter can also add candidates manually. Pipeline for
// each candidate: new → contacted (+ archived). Internal remarks stay
// private. Legacy per-candidate links (shared before the one-link model)
// keep working and show as "Awaiting profile".

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NumberInput } from '@/components/number-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/client-api'
import {
  PAY_TYPE_LABELS, PAY_FREQUENCY_LABELS, WORK_BASIS_LABELS, TRAVEL_LABELS,
  DAY_LABELS, prospectName, paySummary, locationsSummary, availabilitySummary,
  type ProspectData, type Availability, type LocationPref,
} from '@/lib/prospect'
import {
  Archive, CheckSquare, ChevronDown, Copy, Download, Eye, Link2, Loader2, Mail,
  MessageSquare, Phone, Plus, RefreshCw, Search, Send, Sparkles, Trash2, UserPlus,
  UserRound, Users, X, Zap,
} from 'lucide-react'

type ProspectRow = {
  id: string
  token: string
  source: string // link | manual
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

type LinkInfo = {
  id: string
  token: string
  views: number
  submissions: number
  lastViewedAt: string | null
  createdAt: string
}

type Props = {
  onSendChecklist: (candidate: { name: string; email?: string; specialty?: string }) => void
}

const STATUS_ORDER = ['all', 'new', 'contacted', 'awaiting', 'archived']
const STATUS_LABELS: Record<string, string> = {
  all: 'All', new: 'New', contacted: 'Contacted', awaiting: 'Awaiting', archived: 'Archived',
}

function matchesFilter(p: ProspectRow, filter: string): boolean {
  switch (filter) {
    case 'new': return p.status === 'submitted'
    case 'contacted': return p.status === 'contacted'
    case 'awaiting': return ['created', 'sent', 'viewed'].includes(p.status)
    case 'archived': return p.status === 'archived'
    default: return true
  }
}

// ─── Manual-add form state (mirrors the candidate quick form) ────────

type ManualForm = {
  name: string
  phone: string
  email: string
  interest: string
  remarks: string
  jobTitles: string
  specialty: string
  experienceYears: number
  employmentTypes: string[]
  shifts: string[]
  workBasis: 'full_time' | 'part_time' | 'prn' | 'any'
  payType: 'hourly' | 'weekly' | 'monthly' | 'annual' | 'per_shift' | 'per_visit'
  minPay: number
  desiredPay: number
  travelPreference: 'local' | 'travel' | 'relocate'
  locations: LocationPref[]
  startDate: string
  notes: string
  advanced: boolean
}

const BLANK_MANUAL: ManualForm = {
  name: '', phone: '', email: '', interest: '', remarks: '',
  jobTitles: '', specialty: '', experienceYears: 0,
  employmentTypes: [], shifts: [], workBasis: 'any',
  payType: 'hourly', minPay: 0, desiredPay: 0,
  travelPreference: 'travel', locations: [{ city: '', state: '', radiusMiles: undefined }],
  startDate: '', notes: '', advanced: false,
}

function toggle(list: string[], v: string): string[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

export function ProspectsView({ onSendChecklist }: Props) {
  const [items, setItems] = useState<ProspectRow[]>([])
  const [link, setLink] = useState<LinkInfo | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [copied, setCopied] = useState(false)

  const [manualOpen, setManualOpen] = useState(false)
  const [m, setM] = useState<ManualForm>(BLANK_MANUAL)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')

  const [detail, setDetail] = useState<ProspectRow | null>(null)

  const refresh = useCallback(async () => {
    try {
      const [d, l] = await Promise.all([
        api<{ prospects: ProspectRow[] }>('/api/prospects'),
        api<{ link: LinkInfo }>('/api/prospects/link'),
      ])
      setItems(d.prospects)
      setLink(l.link)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load candidates')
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
    new: items.filter((p) => p.status === 'submitted').length,
    awaiting: items.filter((p) => ['created', 'sent', 'viewed'].includes(p.status)).length,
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

  const shareUrl = link ? `${typeof window !== 'undefined' ? window.location.origin : ''}/?p=${link.token}` : ''
  const shareText = `Hi! We're always looking for great healthcare professionals. Tell us what you're looking for — takes about a minute, no account needed:`
  const conversion = link && link.views > 0 ? Math.round((link.submissions / link.views) * 100) : null

  function openManual() {
    setM(BLANK_MANUAL)
    setCreateError('')
    setManualOpen(true)
  }

  const setMf = <K extends keyof ManualForm>(key: K, value: ManualForm[K]) =>
    setM((s) => ({ ...s, [key]: value }))

  async function createManual() {
    if (m.name.trim().length < 2) {
      setCreateError('Add the candidate\u2019s name.')
      return
    }
    if (!m.phone.trim() && !m.email.trim()) {
      setCreateError('Add a phone number or an email — some way to reach this candidate.')
      return
    }
    setCreating(true)
    setCreateError('')
    try {
      const locations = m.advanced
        ? m.locations.filter((l) => l.city.trim() !== '' || l.state.trim() !== '')
        : []
      await api('/api/prospects', {
        method: 'POST',
        body: JSON.stringify({
          name: m.name.trim(),
          phone: m.phone.trim() || undefined,
          email: m.email.trim() || undefined,
          interest: m.interest.trim() || undefined,
          remarks: m.remarks.trim() || undefined,
          data: m.advanced ? {
            jobTitles: m.jobTitles.trim() || undefined,
            specialty: m.specialty.trim() || undefined,
            experienceYears: m.experienceYears > 0 ? m.experienceYears : undefined,
            employmentTypes: m.employmentTypes.length ? m.employmentTypes : undefined,
            shifts: m.shifts.length ? m.shifts : undefined,
            workBasis: m.workBasis !== 'any' ? m.workBasis : undefined,
            payType: m.minPay > 0 || m.desiredPay > 0 ? m.payType : undefined,
            minPay: m.minPay > 0 ? m.minPay : undefined,
            desiredPay: m.desiredPay > 0 ? m.desiredPay : undefined,
            travelPreference: m.travelPreference,
            locations: locations.length ? locations : undefined,
            startDate: m.startDate || undefined,
            notes: m.notes.trim() || undefined,
          } : undefined,
        }),
      })
      setManualOpen(false)
      await refresh()
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : 'Failed to create')
    } finally {
      setCreating(false)
    }
  }

  async function copyShareLink() {
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    } catch { /* clipboard blocked */ }
  }

  async function regenerateLink() {
    if (!confirm('Create a new link? The current link stops working everywhere it was shared. Candidates who already submitted are kept.')) return
    try {
      const d = await api<{ link: LinkInfo }>('/api/prospects/link', { method: 'POST', body: JSON.stringify({ confirm: true }) })
      setLink(d.link)
    } catch { /* non-fatal */ }
  }

  async function patch(p: ProspectRow, body: Record<string, unknown>) {
    try {
      await api(`/api/prospects/${p.id}`, { method: 'PATCH', body: JSON.stringify(body) })
      await refresh()
    } catch { /* non-fatal */ }
  }

  async function remove(p: ProspectRow) {
    if (!confirm(`Delete ${p.candidateName ?? 'this candidate'} and everything they submitted? This cannot be undone.`)) return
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
            <Users className="w-6 h-6 text-[#1F7A44]" /> My candidates
          </h1>
          <p className="text-[13px] text-[#64748b] mt-1">
            {stats.total} candidates · {stats.new} new{stats.awaiting > 0 ? ` · ${stats.awaiting} awaiting old links` : ''} — we don&apos;t cold call
          </p>
        </div>
        <Button onClick={openManual} className="h-11 font-bold gap-2"
          style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)', boxShadow: '0 4px 14px rgba(31,122,68,0.30)' }}>
          <Plus className="w-4 h-4" /> Add candidate manually
        </Button>
      </div>

      {error && (
        <div className="mb-4 text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{error}</div>
      )}

      {/* ===== One-link share card ===== */}
      <div className="rounded-3xl overflow-hidden border border-[#1F7A44]/30 shadow-[0_12px_40px_rgba(15,23,42,0.08)] mb-5"
        style={{ background: 'radial-gradient(500px 180px at 100% 0%, rgba(46,158,91,0.28), transparent 65%), linear-gradient(135deg,#0A2B23 0%, #0E3B32 60%, #124F41 100%)' }}>
        <div className="px-5 sm:px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-[0.9px] text-[#A8CFB8] flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5" /> One link · every candidate
              </div>
              <h2 className="text-[17px] font-extrabold text-white mt-1.5">Share your candidate link</h2>
              <p className="text-[12.5px] text-[#A8CFB8] mt-1 max-w-[560px] leading-relaxed">
                Post it on LinkedIn, drop it in WhatsApp groups, text it — every nurse who opens it fills a quick
                60-second form (name + phone + role, everything else optional) and lands in My candidates below.
              </p>
            </div>
            {link && (
              <div className="flex items-center gap-4 text-right shrink-0">
                <div>
                  <div className="text-[20px] font-extrabold text-white leading-none">{link.views}</div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#A8CFB8] mt-1">opens</div>
                </div>
                <div>
                  <div className="text-[20px] font-extrabold text-white leading-none">{link.submissions}</div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#A8CFB8] mt-1">candidates</div>
                </div>
                <div>
                  <div className="text-[20px] font-extrabold text-[#7BE3A2] leading-none">{conversion != null ? `${conversion}%` : '—'}</div>
                  <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#A8CFB8] mt-1">convert</div>
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1 bg-white/10 border border-white/15 rounded-xl px-3.5 py-2.5">
              <Link2 className="w-4 h-4 shrink-0 text-[#A8CFB8]" />
              <code className="text-[12px] font-bold text-white truncate min-w-0" data-testid="share-url">{shareUrl || '…'}</code>
            </div>
            <Button onClick={copyShareLink}
              className="h-11 font-bold gap-2 px-5 shrink-0"
              style={{ background: copied ? '#1E6B3C' : 'linear-gradient(180deg,#2E9E5B,#1E6B3C)', boxShadow: '0 4px 14px rgba(31,122,68,0.30)' }}>
              {copied ? <CheckSquare className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? 'Copied' : 'Copy link'}
            </Button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(`${shareText} ${shareUrl}`)}`} target="_blank" rel="noreferrer"
              className="h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 bg-white/10 border border-white/15 text-white hover:bg-white/20 transition-colors cursor-pointer">
              <Phone className="w-3.5 h-3.5" /> WhatsApp
            </a>
            <a href={`sms:?&body=${encodeURIComponent(`${shareText} ${shareUrl}`)}`}
              className="h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 bg-white/10 border border-white/15 text-white hover:bg-white/20 transition-colors cursor-pointer">
              <MessageSquare className="w-3.5 h-3.5" /> Text
            </a>
            <a href={`mailto:?subject=${encodeURIComponent('Tell us what you\u2019re looking for')}&body=${encodeURIComponent(`${shareText}\n\n${shareUrl}`)}`}
              className="h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 bg-white/10 border border-white/15 text-white hover:bg-white/20 transition-colors cursor-pointer">
              <Mail className="w-3.5 h-3.5" /> Email
            </a>
            <span className="flex-1" />
            <button type="button" onClick={regenerateLink} title="Stop the current link and create a fresh one"
              className="h-9 px-3 rounded-xl text-[11.5px] font-bold inline-flex items-center gap-1.5 text-[#A8CFB8] hover:text-white hover:bg-white/10 transition-colors cursor-pointer">
              <RefreshCw className="w-3.5 h-3.5" /> New link
            </button>
          </div>
        </div>
      </div>

      {/* ===== Candidates list ===== */}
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
              {items.length === 0 ? 'No candidates yet' : 'Nothing matches this filter'}
            </div>
            <p className="text-[13px] text-[#94a3b8] mt-1 max-w-md mx-auto leading-relaxed">
              {items.length === 0
                ? 'Share your link above — every nurse who fills the quick form lands here. No cold calls needed. You can also add someone you already know.'
                : 'Try a different status filter or clear the search.'}
            </p>
            {items.length === 0 && (
              <Button onClick={openManual} className="mt-4 font-bold gap-2 h-10"
                style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
                <Plus className="w-4 h-4" /> Add a candidate manually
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
                        <SourceBadge source={p.source} />
                        {p.interest && <span className="text-[11px] font-bold text-[#1F7A44] truncate">· {p.interest}</span>}
                      </div>
                      <div className="text-[12px] text-[#94a3b8] mt-1 flex flex-wrap gap-x-2 gap-y-1 leading-relaxed">
                        {d?.specialty && <span className="font-semibold text-[#64748b]">{d.specialty}</span>}
                        {d?.jobTitles && <span className="font-semibold text-[#64748b]">{d.jobTitles}</span>}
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

      {/* ===== Manual add dialog ===== */}
      <Dialog open={manualOpen} onOpenChange={setManualOpen}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto pb-0">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><UserPlus className="w-4 h-4 text-[#1F7A44]" /> Add candidate manually</DialogTitle>
            <DialogDescription>
              Someone you already know? Add them here — they show up in My candidates like a link submission. Only the name and one way to reach them are needed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="m-name" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Name *</Label>
                <Input id="m-name" value={m.name} onChange={(e) => setMf('name', e.target.value)} placeholder="Jordan Miles" className="h-10 mt-1.5" maxLength={160} />
              </div>
              <div>
                <Label htmlFor="m-interest" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Reaching out about (optional)</Label>
                <Input id="m-interest" value={m.interest} onChange={(e) => setMf('interest', e.target.value)} placeholder="ICU RN travel contracts" className="h-10 mt-1.5" maxLength={160} />
              </div>
              <div>
                <Label htmlFor="m-phone" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Phone</Label>
                <Input id="m-phone" value={m.phone} onChange={(e) => setMf('phone', e.target.value)} placeholder="(555) 555-5555" className="h-10 mt-1.5" maxLength={40} />
              </div>
              <div>
                <Label htmlFor="m-email" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Email</Label>
                <Input id="m-email" type="email" value={m.email} onChange={(e) => setMf('email', e.target.value)} placeholder="jordan@email.com" className="h-10 mt-1.5" maxLength={160} />
              </div>
            </div>
            <p className="text-[11.5px] text-[#94a3b8]">* Phone or email — either one is fine, you just need one way to reach them.</p>

            {/* Advanced details — optional, collapsed like the candidate form */}
            <button type="button" onClick={() => setMf('advanced', !m.advanced)}
              className={`w-full flex items-center gap-3 rounded-2xl border px-4 py-3 text-left cursor-pointer transition-colors ${
                m.advanced ? 'bg-[#f0faf2] border-[#9DDBB6]' : 'bg-[#f8fafc] border-[#e2e8f0] hover:border-[#b8c2d4]'
              }`}>
              <Sparkles className={`w-4 h-4 shrink-0 ${m.advanced ? 'text-[#1E6B3C]' : 'text-[#64748b]'}`} />
              <span className="min-w-0">
                <span className="block text-[13px] font-extrabold text-[#0f172a]">
                  {m.advanced ? 'Details — you can fold these away' : 'Add details (optional)'}
                </span>
                <span className="block text-[11.5px] text-[#64748b] mt-0.5">Specialty, pay, locations, availability, notes…</span>
              </span>
              <ChevronDown className={`w-4 h-4 shrink-0 ml-auto text-[#64748b] transition-transform ${m.advanced ? 'rotate-180' : ''}`} />
            </button>

            {m.advanced && (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="m-jt" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Role / job title</Label>
                    <Input id="m-jt" value={m.jobTitles} onChange={(e) => setMf('jobTitles', e.target.value)} placeholder="RN, LPN, CT Tech…" className="h-10 mt-1.5" maxLength={200} />
                  </div>
                  <div>
                    <Label htmlFor="m-spec" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Specialty</Label>
                    <Input id="m-spec" value={m.specialty} onChange={(e) => setMf('specialty', e.target.value)} placeholder="ICU, Med-Surg…" className="h-10 mt-1.5" maxLength={160} />
                  </div>
                  <div>
                    <Label htmlFor="m-exp" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Years of experience</Label>
                    <div className="mt-1.5">
                      <NumberInput id="m-exp" value={m.experienceYears} onChange={(v) => setMf('experienceYears', v)} step={0.5} placeholder="e.g. 5" className="h-10" />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="m-start" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Earliest start date</Label>
                    <Input id="m-start" type="date" value={m.startDate} onChange={(e) => setMf('startDate', e.target.value)} className="h-10 mt-1.5" />
                  </div>
                </div>

                <ManualChips label="Employment type" options={['Contract', 'Permanent', 'Ongoing', 'Locums', 'Per diem', 'Travel']}
                  selected={m.employmentTypes} onToggle={(v) => setMf('employmentTypes', toggle(m.employmentTypes, v))} />
                <ManualChips label="Shift" options={['Day', 'Night', 'Evening', 'Rotating', 'Any']}
                  selected={m.shifts} onToggle={(v) => setMf('shifts', toggle(m.shifts, v))} />
                <ManualChips label="Work basis" options={Object.entries(WORK_BASIS_LABELS).map(([v, l]) => `${v}:${l}`)}
                  selected={m.workBasis !== 'any' ? [`${m.workBasis}:${WORK_BASIS_LABELS[m.workBasis]}`] : []}
                  onToggle={(sel) => {
                    const v = sel.split(':')[0] as ManualForm['workBasis']
                    setMf('workBasis', m.workBasis === v ? 'any' : v)
                  }} />
                <ManualChips label="Travel preference" options={Object.entries(TRAVEL_LABELS).map(([v, l]) => `${v}:${l}`)}
                  selected={[`${m.travelPreference}:${TRAVEL_LABELS[m.travelPreference]}`]}
                  onToggle={(sel) => {
                    const v = sel.split(':')[0] as ManualForm['travelPreference']
                    if (v !== m.travelPreference) setMf('travelPreference', v)
                  }} />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="m-paytype" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Pay type</Label>
                    <select id="m-paytype" value={m.payType} onChange={(e) => setMf('payType', e.target.value as ManualForm['payType'])}
                      className="w-full h-10 mt-1.5 rounded-xl border border-[#d8dee9] px-3 text-[13.5px] font-medium bg-white outline-none focus:border-[#1F7A44]">
                      {Object.entries(PAY_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="m-minpay" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Minimum pay</Label>
                    <div className="mt-1.5">
                      <NumberInput id="m-minpay" value={m.minPay} onChange={(v) => setMf('minPay', v)} step={0.5} placeholder="e.g. 45" className="h-10" />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="m-paydesired" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Desired pay</Label>
                    <div className="mt-1.5">
                      <NumberInput id="m-paydesired" value={m.desiredPay} onChange={(v) => setMf('desiredPay', v)} step={0.5} placeholder="e.g. 55" className="h-10" />
                    </div>
                  </div>
                </div>

                <div>
                  <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Locations they&apos;d work</Label>
                  <div className="space-y-2 mt-1.5">
                    {m.locations.map((loc, i) => (
                      <div key={i} className="flex items-end gap-2 rounded-2xl border border-[#eaeef5] bg-[#fafbff] px-3 py-2.5">
                        <div className="flex-1 grid grid-cols-3 gap-2">
                          <Input value={loc.city} onChange={(e) => setMf('locations', m.locations.map((l, j) => (j === i ? { ...l, city: e.target.value } : l)))} placeholder="City" className="h-9" />
                          <Input value={loc.state} onChange={(e) => setMf('locations', m.locations.map((l, j) => (j === i ? { ...l, state: e.target.value.toUpperCase().slice(0, 2) } : l)))} placeholder="ST" className="h-9" />
                          <div>
                            <NumberInput value={loc.radiusMiles ?? 0} onChange={(v) => setMf('locations', m.locations.map((l, j) => (j === i ? { ...l, radiusMiles: v || undefined } : l)))} step={5} placeholder="mi" className="h-9" />
                          </div>
                        </div>
                        {m.locations.length > 1 && (
                          <Button variant="ghost" size="sm" onClick={() => setMf('locations', m.locations.filter((_, j) => j !== i))}
                            className="h-8 text-[#E5484D] hover:bg-[#FDEEEE]">Remove</Button>
                        )}
                      </div>
                    ))}
                    <Button variant="outline" size="sm" onClick={() => setMf('locations', [...m.locations, { city: '', state: '', radiusMiles: undefined }])}
                      className="h-9 border-dashed border-[#9DDBB6] text-[#1E6B3C] font-bold gap-1.5">
                      <Plus className="w-3.5 h-3.5" /> Location
                    </Button>
                  </div>
                </div>

                <div>
                  <Label htmlFor="m-notes" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Notes</Label>
                  <textarea id="m-notes" value={m.notes} onChange={(e) => setMf('notes', e.target.value)} rows={2} maxLength={3000}
                    placeholder="What matters to them in the next role…"
                    className="w-full mt-1.5 rounded-xl border border-[#d8dee9] px-3.5 py-2.5 text-[14px] outline-none focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] resize-none" />
                </div>
              </div>
            )}

            <div>
              <Label htmlFor="m-remarks" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Internal remarks (optional)</Label>
              <textarea id="m-remarks" value={m.remarks} onChange={(e) => setMf('remarks', e.target.value)} rows={2} maxLength={4000}
                placeholder="Private to you — e.g. Met at AORN conference, follow up in January. Do not call during shifts."
                className="w-full mt-1.5 rounded-xl border border-[#d8dee9] px-3.5 py-2.5 text-[14px] outline-none focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] resize-none" />
              <p className="text-[11.5px] text-[#94a3b8] mt-1.5">Never shown to the candidate.</p>
            </div>

            {createError && <div className="text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{createError}</div>}
          </div>
          <DialogFooter className="sticky bottom-0 bg-white border-t border-[#eef1f6] pt-3 pb-4 -mx-6 px-6 rounded-b-lg">
            <Button variant="ghost" onClick={() => setManualOpen(false)}>Cancel</Button>
            <Button onClick={createManual} disabled={creating} className="font-bold gap-2"
              style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Add candidate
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
                  {prospectName(detail) || detail.label || 'Candidate'}
                  <SourceBadge source={detail.source} />
                  <ProspectStatusChip status={detail.status} />
                </DialogTitle>
                <DialogDescription>
                  {detail.interest ? `Reaching out about: ${detail.interest} · ` : ''}
                  added {new Date(detail.createdAt).toLocaleDateString()}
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
                    An old-style individual link — it still works, or wait for their submission.
                  </p>
                  <div className="mt-3.5 flex items-center justify-center gap-2">
                    <code className="text-[11px] bg-white border border-[#e2e7f0] rounded-lg px-2.5 py-1.5 break-all text-[#334155]">
                      {typeof window !== 'undefined' ? `${window.location.origin}/?p=${detail.token}` : ''}
                    </code>
                    <Button variant="outline" size="sm" className="h-9 shrink-0"
                      onClick={() => navigator.clipboard.writeText(`${window.location.origin}/?p=${detail.token}`).catch(() => {})}>
                      <Copy className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>
              )}

              {/* Internal remarks — private */}
              {detail.remarks.trim() !== '' && (
                <div className="mt-4 rounded-2xl border border-[#fde68a] bg-[#fffbeb] px-4 py-3.5">
                  <div className="text-[11px] font-extrabold uppercase tracking-[0.7px] text-[#92400e]">
                    Internal remarks — private, never shown to the candidate
                  </div>
                  <p className="text-[12.5px] text-[#78350f] mt-1.5 leading-relaxed whitespace-pre-wrap">{detail.remarks}</p>
                </div>
              )}

              <DialogFooter className="flex !justify-between sm:!justify-between gap-2 flex-wrap sticky bottom-0 bg-white border-t border-[#eef1f6] pt-3 pb-4 -mx-6 px-6 rounded-b-lg shadow-[0_-8px_16px_-12px_rgba(15,23,42,0.18)]">
                <div className="flex items-center gap-2 flex-wrap">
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

// ─── Source badge (link vs manual) ──────────────────────────────────

function SourceBadge({ source }: { source: string }) {
  const manual = source === 'manual'
  return (
    <span title={manual ? 'Added manually' : 'Submitted via your link'}
      className={`text-[9.5px] font-extrabold uppercase tracking-[0.6px] px-1.5 py-0.5 rounded-md border ${
        manual
          ? 'bg-[#eff6ff] border-[#bfdbfe] text-[#1d4ed8]'
          : 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]'
      }`}>
      {manual ? 'Manual' : 'Link'}
    </span>
  )
}

// ─── Status chip ────────────────────────────────────────────────────

function ProspectStatusChip({ status }: { status: string }) {
  const map: Record<string, { text: string; cls: string }> = {
    created: { text: 'Awaiting', cls: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#64748b]' },
    sent: { text: 'Awaiting', cls: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#64748b]' },
    viewed: { text: 'Awaiting', cls: 'bg-[#f1f5f9] border-[#e2e8f0] text-[#64748b]' },
    submitted: { text: 'New', cls: 'bg-[#DFF2E3] border-[#BFE3CE] text-[#2E7D4F]' },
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

// ─── Manual-dialog chip row (value:label encoded options) ───────────

function ManualChips({ label, options, selected, onToggle }: {
  label: string; options: string[]; selected: string[]; onToggle: (v: string) => void
}) {
  return (
    <div>
      <span className="block text-[10.5px] font-bold tracking-[0.6px] uppercase text-[#334155] mb-1.5">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o)
          return (
            <button key={o} type="button" onClick={() => onToggle(o)}
              className={`h-8 px-3 rounded-lg border text-[12px] font-bold cursor-pointer transition-colors ${
                on ? 'bg-[#E9F5EC] border-[#9DDBB6] text-[#1E6B3C]' : 'bg-white border-[#d8dee9] text-[#64748b] hover:border-[#b8c2d4]'
              }`}>{o.split(':')[1] ?? o}</button>
          )
        })}
      </div>
    </div>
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
