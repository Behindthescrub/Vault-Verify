'use client'

// Admin console → Candidate master data ("farming" view): every candidate
// farmed across ALL recruiter accounts, tagged by source of entry
// (skills checklist / checklist manual entry / prospect link / manual add).
// Recruiters only ever see their own rows; this is the superadmin view.
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/client-api'
import { ratingColor } from '@/components/rating'
import type { AdminCandidateRow, AdminCandidatesStats } from '@/lib/types'
import {
  ClipboardList, Download, Loader2, Mail, Phone, Search, Sprout,
  Star, UserPlus, UserRound, Users2,
} from 'lucide-react'

const SOURCE_TABS: { key: string; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'checklist', label: 'Checklists' },
  { key: 'prospect_link', label: 'Prospect links' },
  { key: 'manual', label: 'Manual adds' },
]

export function CandidatesPanel() {
  const [rows, setRows] = useState<AdminCandidateRow[]>([])
  const [stats, setStats] = useState<AdminCandidatesStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [source, setSource] = useState('all')
  const [q, setQ] = useState('')
  const [detail, setDetail] = useState<AdminCandidateRow | null>(null)

  useEffect(() => {
    api<{ candidates: AdminCandidateRow[]; stats: AdminCandidatesStats }>('/api/admin/candidates')
      .then((d) => { setRows(d.candidates); setStats(d.stats) })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
      .finally(() => setLoading(false))
  }, [])

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return rows
      .filter((r) => {
        if (source === 'all') return true
        if (source === 'checklist') return r.kind === 'checklist'
        if (source === 'manual') return r.source === 'prospect_manual' || r.source === 'checklist_manual'
        return r.source === 'prospect_link'
      })
      .filter((r) => {
        if (!needle) return true
        const hay = [
          r.name, r.email, r.phone, r.jobTitle, r.specialty, r.notes,
          r.recruiterEmail, r.recruiterCompany, r.locations,
        ].filter(Boolean).join(' ').toLowerCase()
        return hay.includes(needle)
      })
  }, [rows, source, q])

  return (
    <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] overflow-hidden">
      {/* Header */}
      <div className="px-6 sm:px-7 py-5 border-b border-[#eef1f6] bg-gradient-to-b from-[#fbfcfe] to-[#f5f7fb]">
        <div className="flex items-start gap-3 flex-wrap">
          <div className="w-11 h-11 rounded-2xl bg-[#E9F5EC] border border-[#CBE8D6] flex items-center justify-center text-[#1F7A44] shrink-0">
            <Sprout className="w-5.5 h-5.5" />
          </div>
          <div className="flex-1 min-w-[220px]">
            <h2 className="text-[17px] font-extrabold tracking-tight text-[#0f172a] flex items-center gap-2">
              Candidate master data
              <span className="text-[11px] font-bold bg-[#E9F5EC] text-[#1E6B3C] border border-[#CBE8D6] px-2 py-0.5 rounded-full">
                {rows.length} farmed
              </span>
            </h2>
            <p className="text-[12.5px] text-[#64748b] mt-0.5">
              Every candidate farmed across all recruiter accounts — name, number, email, job title, specialty —
              tagged by how they came in. Recruiters only ever see their own; this is the platform-wide view.
            </p>
          </div>
          <a href="/api/admin/candidates/export" download
            className="h-10 inline-flex items-center gap-2 text-[13px] font-bold px-4 rounded-xl bg-[#f1f4f9] text-[#475569] hover:bg-[#e5e9f0] transition-colors shrink-0"
            style={{ textDecoration: 'none' }}>
            <Download className="w-4 h-4" /> Export CSV
          </a>
        </div>

        {/* Stats */}
        {stats && (
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <StatChip icon={<Sprout className="w-3.5 h-3.5" />} label="Total farmed" value={stats.total} sub={`${stats.thisWeek} this week`} />
            <StatChip icon={<ClipboardList className="w-3.5 h-3.5" />} label="Via checklists" value={stats.checklists} sub={`${stats.checklistsCompleted} completed`} />
            <StatChip icon={<UserPlus className="w-3.5 h-3.5" />} label="Via prospect links" value={stats.prospectLinks} sub="quick form submits" />
            <StatChip icon={<UserRound className="w-3.5 h-3.5" />} label="Manual adds" value={stats.manualAdds} sub="recruiter-entered" />
          </div>
        )}

        {/* Filters */}
        <div className="mt-4 flex items-center gap-2.5 flex-wrap">
          <div className="inline-flex rounded-xl border border-[#e2e8f0] bg-white p-1 gap-0.5">
            {SOURCE_TABS.map((t) => (
              <button key={t.key} type="button" onClick={() => setSource(t.key)}
                className={`h-7 px-3 rounded-lg text-[12px] font-bold cursor-pointer transition-colors ${
                  source === t.key ? 'bg-[#1F7A44] text-white' : 'text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#334155]'
                }`}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, phone, email, specialty, recruiter…" className="h-10 pl-9" />
          </div>
        </div>
      </div>

      {/* Rows */}
      {error ? (
        <div className="px-6 py-6 text-[13px] font-semibold text-[#E5484D]">{error}</div>
      ) : loading ? (
        <div className="py-14 flex justify-center text-[#94a3b8]"><Loader2 className="w-6 h-6 animate-spin" /></div>
      ) : visible.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <Sprout className="w-10 h-10 mx-auto text-[#CBE8D6] mb-3" />
          <div className="text-[14.5px] font-bold text-[#334155]">No candidates farmed yet</div>
          <p className="text-[12.5px] text-[#94a3b8] mt-1 max-w-md mx-auto">
            Every checklist response and prospect submission across the platform lands here automatically.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#eef1f6]">
          {visible.map((r) => (
            <button key={`${r.kind}-${r.id}`} type="button" onClick={() => setDetail(r)}
              className="w-full text-left px-5 sm:px-6 py-3.5 flex items-center gap-3 flex-wrap hover:bg-[#f8fafc] transition-colors cursor-pointer">
              <div className="min-w-0 flex-1 basis-[220px]">
                <div className="text-[14px] font-bold text-[#0f172a] truncate flex items-center gap-2 flex-wrap">
                  {r.name}
                  <SourceBadge source={r.source} />
                </div>
                <div className="text-[11.5px] text-[#94a3b8] truncate flex items-center gap-1.5 mt-0.5 flex-wrap">
                  {r.email && <span className="inline-flex items-center gap-1"><Mail className="w-3 h-3" />{r.email}</span>}
                  {r.phone && <span className="inline-flex items-center gap-1"><Phone className="w-3 h-3" />{r.phone}</span>}
                  {r.jobTitle && <span className="font-semibold text-[#64748b]">{r.jobTitle}</span>}
                  {r.specialty && <span className="font-semibold text-[#64748b]">· {r.specialty}</span>}
                  {r.experienceYears != null && r.experienceYears > 0 && <span>· {r.experienceYears} yrs</span>}
                </div>
                {(r.pay || r.locations || r.hasResume) && (
                  <div className="text-[11.5px] text-[#94a3b8] mt-0.5 truncate">
                    {r.pay && <span className="text-[#1E6B3C] font-semibold">{r.pay}</span>}
                    {r.locations && <span>{r.pay ? ' · ' : ''}{r.locations}</span>}
                    {r.hasResume && <span className="text-[#2E9E5B] font-semibold"> · resume attached</span>}
                  </div>
                )}
              </div>
              <div className="text-right shrink-0">
                <div className="flex items-center gap-2 justify-end">
                  <StatusChip label={r.statusLabel} status={r.status} />
                  {r.avgRating != null && (
                    <span className={`text-[13px] font-extrabold tabular-nums ${ratingColor(r.avgRating)}`}>
                      {r.avgRating.toFixed(1)}
                    </span>
                  )}
                </div>
                <div className="text-[10.5px] text-[#94a3b8] mt-1 flex items-center gap-1 justify-end">
                  <Users2 className="w-3 h-3" />
                  {r.recruiterCompany || r.recruiterEmail}
                  {' · '}
                  {new Date(r.activityAt ?? r.createdAt).toLocaleDateString()}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Detail dialog */}
      <Dialog open={!!detail} onOpenChange={(o) => { if (!o) setDetail(null) }}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 flex-wrap">
                  {detail.name}
                  <SourceBadge source={detail.source} />
                  <StatusChip label={detail.statusLabel} status={detail.status} />
                </DialogTitle>
                <DialogDescription>
                  {`Farmed via ${detail.sourceLabel.toLowerCase()} · recruiter ${detail.recruiterEmail}${detail.recruiterCompany ? ` (${detail.recruiterCompany})` : ''}`}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3.5">
                <Block title="Contact">
                  {detail.email || detail.phone ? (
                    <div className="space-y-1.5">
                      {detail.email && <div className="flex items-center gap-2 text-[13px] text-[#334155] font-medium"><Mail className="w-3.5 h-3.5 text-[#94a3b8]" />{detail.email}</div>}
                      {detail.phone && <div className="flex items-center gap-2 text-[13px] text-[#334155] font-medium"><Phone className="w-3.5 h-3.5 text-[#94a3b8]" />{detail.phone}</div>}
                    </div>
                  ) : (
                    <p className="text-[12.5px] text-[#94a3b8]">No contact captured</p>
                  )}
                </Block>
                <Block title="The opportunity">
                  <div className="space-y-1">
                    <KV k="Job title" v={detail.jobTitle} />
                    <KV k="Specialty" v={detail.specialty} />
                    <KV k="Experience" v={detail.experienceYears != null && detail.experienceYears > 0 ? `${detail.experienceYears} year${detail.experienceYears === 1 ? '' : 's'}` : null} />
                    <KV k="Skills rating" v={detail.avgRating != null ? `${detail.avgRating.toFixed(1)} of 4 (self-assessed)` : null} />
                  </div>
                </Block>
                {(detail.pay || detail.locations || detail.availability) && (
                  <Block title="What they want">
                    <div className="space-y-1">
                      <KV k="Pay" v={detail.pay} />
                      <KV k="Locations" v={detail.locations} />
                      <KV k="Availability" v={detail.availability} />
                    </div>
                  </Block>
                )}
                {detail.notes && (
                  <Block title="Notes from the candidate">
                    <p className="text-[13px] text-[#334155] leading-relaxed whitespace-pre-wrap">{detail.notes}</p>
                  </Block>
                )}
                {detail.hasResume && (
                  <Button variant="outline" className="w-full h-10 font-bold gap-2 border-[#9DDBB6] text-[#1E6B3C]"
                    onClick={() => window.open(`/api/prospects/${detail.id}/resume`, '_blank')}>
                    <Download className="w-4 h-4" /> Download resume
                  </Button>
                )}
                {detail.kind === 'checklist' && (
                  <p className="text-[11.5px] text-[#94a3b8] flex items-start gap-1.5">
                    <Star className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    Full score sheet is in the &ldquo;Checklist data&rdquo; tab — ratings are self-assessed, not independently verified.
                  </p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function StatChip({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: number; sub: string }) {
  return (
    <div className="rounded-2xl border border-[#eef1f6] bg-white px-3.5 py-2.5">
      <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.6px] text-[#64748b]">
        {icon} {label}
      </div>
      <div className="text-[20px] font-extrabold text-[#0f172a] leading-none mt-1 tabular-nums">{value}</div>
      <div className="text-[10.5px] text-[#94a3b8] mt-0.5">{sub}</div>
    </div>
  )
}

export function SourceBadge({ source }: { source: string }) {
  const styles: Record<string, { label: string; cls: string }> = {
    checklist: { label: 'Checklist', cls: 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]' },
    checklist_manual: { label: 'Checklist · manual', cls: 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]' },
    prospect_link: { label: 'Prospect link', cls: 'bg-[#eff6ff] border-[#bfdbfe] text-[#1d4ed8]' },
    prospect_manual: { label: 'Manual add', cls: 'bg-[#f5f3ff] border-[#ddd6fe] text-[#6d28d9]' },
  }
  const m = styles[source] ?? styles.checklist
  return (
    <span className={`text-[9.5px] font-extrabold uppercase tracking-[0.6px] px-1.5 py-0.5 rounded-md border ${m.cls}`}>
      {m.label}
    </span>
  )
}

function StatusChip({ label, status }: { label: string; status: string }) {
  const done = status === 'submitted' || status === 'contacted'
  const awaiting = status === 'sent' || status === 'viewed' || status === 'created'
  return (
    <span className={`text-[10px] font-bold uppercase tracking-[0.4px] px-2 py-1 rounded-full border ${
      done ? 'bg-[#DFF2E3] border-[#BFE3CE] text-[#2E7D4F]'
        : awaiting ? 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]'
          : 'bg-[#f1f5f9] border-[#e2e8f0] text-[#64748b]'
    }`}>
      {label}
    </span>
  )
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-[#eaeef5] bg-white px-4 py-3.5">
      <div className="text-[11px] font-extrabold uppercase tracking-[0.7px] text-[#334155] mb-2">{title}</div>
      {children}
    </div>
  )
}

function KV({ k, v }: { k: string; v: string | null }) {
  if (!v || v.trim() === '') return null
  return (
    <div className="flex items-baseline gap-3 py-[3px]">
      <span className="text-[11.5px] font-semibold text-[#94a3b8] w-24 shrink-0">{k}</span>
      <span className="text-[13px] text-[#0f172a] font-medium min-w-0">{v}</span>
    </div>
  )
}
