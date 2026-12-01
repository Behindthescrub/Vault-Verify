'use client'

// My candidates — the ATS table. Proper filters (stage, lead heat, source
// channel, resume/phone/email present), sortable columns, click a name to
// open the full profile. The smart box above it handles pasted data and
// natural-language search.

import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/client-api'
import type { ProspectListRow } from '@/lib/types'
import { STAGES, STAGE_LABELS, STAGE_BADGE, heatFromLastContact, type Heat, type Stage } from '@/lib/pipeline'
import { relDaysEt, fmtEtDate } from '@/lib/est-time'
import { matchesQuery, type CandidateQuery } from '@/lib/query-parse'
import { specialtySummary } from '@/lib/prospect'
import { AiAssistBox } from '@/components/ai-assist-box'
import { ChannelBadge, HeatBadge } from '@/components/candidate-detail'
import {
  ArrowDown, ArrowUp, Download, Eye, Loader2, Phone, Mail, Plus, Search, UserPlus, Users,
} from 'lucide-react'

type Props = {
  items: ProspectListRow[]
  loading: boolean
  error: string
  aiConfigured: boolean
  aiProviderLabel: string | null
  onOpenCandidate: (id: string) => void
  onAddManual: () => void
  onRefresh: () => void
}

type SortKey = 'name' | 'stage' | 'lastContactedAt' | 'lastViewedAt' | 'createdAt'

const CHANNEL_FILTERS: { key: string; label: string }[] = [
  { key: 'primary', label: 'Main link' },
  { key: 'linkedin', label: 'LinkedIn' },
  { key: 'whatsapp', label: 'WhatsApp' },
  { key: 'facebook', label: 'Facebook' },
  { key: 'sms', label: 'Text' },
  { key: 'email', label: 'Email' },
  { key: 'other', label: 'Other link' },
  { key: 'manual', label: 'Manual' },
  { key: 'earlier', label: 'Earlier link' },
]

const STAGE_FILTERS = STAGES

export function CandidatesTable({ items, loading, error, aiConfigured, aiProviderLabel, onOpenCandidate, onAddManual, onRefresh }: Props) {
  const [query, setQuery] = useState('')
  const [stages, setStages] = useState<string[]>([])
  const [heats, setHeats] = useState<Heat[]>([])
  const [channels, setChannels] = useState<string[]>([])
  const [wants, setWants] = useState<string[]>([]) // resume | phone | email | both
  const [aiQuery, setAiQuery] = useState<CandidateQuery | null>(null)
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'createdAt', dir: -1 })

  const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])

  const rowsForQuery = useMemo(() => {
    if (!aiQuery) return null
    return items.filter((p) => {
      const d = p.data
      return matchesQuery(aiQuery, {
        interest: p.interest,
        jobTitles: d?.jobTitles ?? null,
        specialty: specialtySummary(d) || null,
        notes: d?.notes ?? null,
        locationsText: (d?.locations ?? []).map((l) => `${l.city}, ${l.state}`).join(' · ') + ' ' + (d?.jobTitles ?? '') + ' ' + specialtySummary(d),
        minPay: d?.minPay ?? null,
        payType: d?.payType ?? null,
        travelPreference: d?.openToTravelAnywhere ? 'travel' : d?.travelPreference ?? null,
        shifts: d?.shifts ?? null,
      })
    })
  }, [items, aiQuery])

  const matchCount = rowsForQuery ? rowsForQuery.length : null

  const visible = useMemo(() => {
    const base = rowsForQuery ?? items
    const q = query.trim().toLowerCase()
    return base
      .filter((p) => {
        if (stages.length > 0 && !stages.includes(p.stage)) return false
        const h = heatFromLastContact(p.lastContactedAt)
        if (heats.length > 0 && !heats.includes(h)) return false
        if (channels.length > 0 && !channels.includes(p.channel)) return false
        if (wants.includes('resume') && !p.hasResume) return false
        if (wants.includes('phone') && !p.candidatePhone?.trim()) return false
        if (wants.includes('email') && !p.candidateEmail?.trim()) return false
        if (wants.includes('both') && !(p.candidatePhone?.trim() && p.candidateEmail?.trim())) return false
        if (q) {
          const hay = [
            p.candidateName, p.label, p.interest, p.remarks,
            specialtySummary(p.data), p.data?.jobTitles, p.data?.notes,
            ...(p.data?.locations ?? []).map((l) => `${l.city} ${l.state}`),
          ].filter(Boolean).join(' ').toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      })
      .sort((a, b) => {
        const dir = sort.dir
        switch (sort.key) {
          case 'name':
            return dir * ((a.candidateName ?? '').localeCompare(b.candidateName ?? ''))
          case 'stage':
            return dir * (STAGES.indexOf(a.stage as Stage) - STAGES.indexOf(b.stage as Stage))
          case 'lastContactedAt': {
            const av = a.lastContactedAt ? new Date(a.lastContactedAt).getTime() : 0
            const bv = b.lastContactedAt ? new Date(b.lastContactedAt).getTime() : 0
            return dir * (av - bv)
          }
          case 'lastViewedAt': {
            const av = a.lastViewedAt ? new Date(a.lastViewedAt).getTime() : 0
            const bv = b.lastViewedAt ? new Date(b.lastViewedAt).getTime() : 0
            return dir * (av - bv)
          }
          default:
            return dir * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
        }
      })
  }, [rowsForQuery, items, query, stages, heats, channels, wants, sort])

  const stats = useMemo(() => ({
    total: items.length,
    hot: items.filter((p) => heatFromLastContact(p.lastContactedAt) === 'hot').length,
    newCount: items.filter((p) => p.stage === 'new').length,
    active: items.filter((p) => !['rejected', 'backout', 'archived'].includes(p.stage)).length,
  }), [items])

  const hasFilters = stages.length > 0 || heats.length > 0 || channels.length > 0 || wants.length > 0 || query.trim() !== '' || !!aiQuery

  function clearFilters() {
    setStages([]); setHeats([]); setChannels([]); setWants([]); setQuery(''); setAiQuery(null)
  }

  function header(key: SortKey, label: string, className = '') {
    const active = sort.key === key
    return (
      <button type="button"
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : -1 }))}
        className={`inline-flex items-center gap-1 text-[10.5px] font-extrabold uppercase tracking-[0.6px] cursor-pointer transition-colors hover:text-[#1E6B3C] ${active ? 'text-[#1E6B3C]' : 'text-[#94a3b8]'} ${className}`}>
        {label}
        {active ? (sort.dir === 1 ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />) : null}
      </button>
    )
  }

  return (
    <div>
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
        <div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[#0f172a] flex items-center gap-2.5">
            <Users className="w-6 h-6 text-[#1F7A44]" /> My candidates
          </h1>
          <p className="text-[13px] text-[#64748b] mt-1">
            {stats.total} candidates · {stats.newCount} new · {stats.hot} hot · {stats.active} active — we don&apos;t cold call
          </p>
        </div>
        <Button onClick={onAddManual} className="h-11 font-bold gap-2"
          style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)', boxShadow: '0 4px 14px rgba(31,122,68,0.30)' }}>
          <Plus className="w-4 h-4" /> Add candidate manually
        </Button>
      </div>

      {error && (
        <div className="mb-4 text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{error}</div>
      )}

      {/* Smart box */}
      <AiAssistBox
        aiConfigured={aiConfigured}
        aiProviderLabel={aiProviderLabel}
        onCandidateAdded={onRefresh}
        onOpenCandidate={onOpenCandidate}
        onQuery={setAiQuery}
        existingCount={items.length}
        matchCount={matchCount}
      />

      {/* Filters + table */}
      <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b border-[#eef1f6] bg-[#f8fafc] space-y-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, specialty, remarks, city…" className="h-10 pl-9" />
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <ChipRow label="Stage" options={STAGE_FILTERS.map((s) => ({ key: s, label: STAGE_LABELS[s] }))} selected={stages} onToggle={(v) => setStages(toggle(stages, v))} />
              <ChipRow label="Heat" options={[
                { key: 'hot', label: 'Hot' }, { key: 'warm', label: 'Warm' }, { key: 'cold', label: 'Cold' },
              ]} selected={heats} onToggle={(v) => setHeats(toggle(heats, v as Heat))} />
              <ChipRow label="Source" options={CHANNEL_FILTERS} selected={channels} onToggle={(v) => setChannels(toggle(channels, v))} />
              <ChipRow label="Has" options={[
                { key: 'resume', label: 'Resume' }, { key: 'phone', label: 'Phone' }, { key: 'email', label: 'Email' }, { key: 'both', label: 'Phone+Email' },
              ]} selected={wants} onToggle={(v) => setWants(toggle(wants, v))} />
              {hasFilters && (
                <button type="button" onClick={clearFilters}
                  className="h-8 px-2.5 rounded-lg text-[11.5px] font-bold text-[#B4222A] hover:bg-[#FDEEEE] transition-colors cursor-pointer">
                  Clear all
                </button>
              )}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="py-16 flex justify-center text-[#94a3b8]"><Loader2 className="w-6 h-6 animate-spin" /></div>
        ) : visible.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <UserPlus className="w-10 h-10 mx-auto text-[#CBE8D6] mb-3" />
            <div className="font-bold text-[15px] text-[#334155]">
              {items.length === 0 ? 'No candidates yet' : 'Nothing matches these filters'}
            </div>
            <p className="text-[13px] text-[#94a3b8] mt-1 max-w-md mx-auto leading-relaxed">
              {items.length === 0
                ? 'Share your permanent link (Prospect links tab above) — every nurse who fills the quick form lands here. No cold calls needed.'
                : 'Try clearing a filter or search differently.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse" data-testid="candidates-table">
              <thead>
                <tr className="border-b border-[#eef1f6] bg-[#fafbfc]">
                  <th className="px-4 sm:px-5 py-2.5">{header('name', 'Candidate', 'min-w-[180px]')}</th>
                  <th className="px-3 py-2.5">{header('stage', 'Stage')}</th>
                  <th className="px-3 py-2.5"><span className="text-[10.5px] font-extrabold uppercase tracking-[0.6px] text-[#94a3b8]">Heat</span></th>
                  <th className="px-3 py-2.5 hidden lg:table-cell"><span className="text-[10.5px] font-extrabold uppercase tracking-[0.6px] text-[#94a3b8]">Interest / location</span></th>
                  <th className="px-3 py-2.5 hidden md:table-cell"><span className="text-[10.5px] font-extrabold uppercase tracking-[0.6px] text-[#94a3b8]">Source</span></th>
                  <th className="px-3 py-2.5"><span className="text-[10.5px] font-extrabold uppercase tracking-[0.6px] text-[#94a3b8]">Contact</span></th>
                  <th className="px-3 py-2.5">{header('lastContactedAt', 'Last contacted')}</th>
                  <th className="px-3 py-2.5 hidden sm:table-cell">{header('lastViewedAt', 'Last viewed')}</th>
                  <th className="px-3 py-2.5 hidden sm:table-cell">{header('createdAt', 'Added')}</th>
                  <th className="px-3 py-2.5 w-8"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef1f6]">
                {visible.map((p) => {
                  const name = p.candidateName || p.label || 'Unknown candidate'
                  const d = p.data
                  const loc = (d?.locations ?? []).slice(0, 2).map((l) => `${l.city}${l.state ? `, ${l.state}` : ''}`).join(' · ')
                  return (
                    <tr key={p.id} className={`hover:bg-[#f8fafc] transition-colors cursor-pointer group ${p.stage === 'archived' ? 'opacity-55' : ''}`}
                      onClick={() => onOpenCandidate(p.id)} data-testid="candidate-row">
                      <td className="px-4 sm:px-5 py-3">
                        <div className="font-bold text-[13.5px] text-[#0f172a] truncate max-w-[220px] flex items-center gap-1.5">
                          {name}
                          {p.hasResume && <span title="Resume attached"><Download className="w-3 h-3 text-[#1F7A44] shrink-0" /></span>}
                        </div>
                        {p.interest && <div className="text-[11.5px] text-[#1F7A44] font-semibold truncate max-w-[220px]">{p.interest}</div>}
                      </td>
                      <td className="px-3 py-3">
                        <span className={`text-[10.5px] font-extrabold uppercase tracking-wide px-2 py-1 rounded-full border whitespace-nowrap ${STAGE_BADGE[p.stage as Stage] ?? STAGE_BADGE.new}`}>
                          {STAGE_LABELS[p.stage as Stage] ?? p.stage}
                        </span>
                      </td>
                      <td className="px-3 py-3"><HeatBadge heat={heatFromLastContact(p.lastContactedAt)} /></td>
                      <td className="px-3 py-3 hidden lg:table-cell">
                        <div className="text-[12px] text-[#334155] font-semibold truncate max-w-[200px]">
                          {specialtySummary(d) || d?.jobTitles || '—'}
                        </div>
                        {loc && <div className="text-[11.5px] text-[#94a3b8] truncate max-w-[200px]">{loc}</div>}
                      </td>
                      <td className="px-3 py-3 hidden md:table-cell"><ChannelBadge channel={p.channel} /></td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-1.5">
                          {p.candidatePhone && (
                            <a href={`tel:${p.candidatePhone}`} title={p.candidatePhone} onClick={(e) => e.stopPropagation()}
                              className="w-7 h-7 rounded-lg border border-[#CBE8D6] bg-[#E9F5EC] text-[#1E6B3C] inline-flex items-center justify-center hover:bg-[#d9f0de] transition-colors">
                              <Phone className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {p.candidateEmail && (
                            <a href={`mailto:${p.candidateEmail}`} title={p.candidateEmail} onClick={(e) => e.stopPropagation()}
                              className="w-7 h-7 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8] inline-flex items-center justify-center hover:bg-[#e2edfb] transition-colors">
                              <Mail className="w-3.5 h-3.5" />
                            </a>
                          )}
                          {!p.candidatePhone && !p.candidateEmail && <span className="text-[11.5px] text-[#cbd5e1]">—</span>}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span className="text-[12px] text-[#334155] font-semibold whitespace-nowrap">{relDaysEt(p.lastContactedAt) ?? '—'}</span>
                      </td>
                      <td className="px-3 py-3 hidden sm:table-cell">
                        <span className="text-[12px] text-[#64748b] font-semibold whitespace-nowrap">{relDaysEt(p.lastViewedAt) ?? '—'}</span>
                      </td>
                      <td className="px-3 py-3 hidden sm:table-cell">
                        <span className="text-[12px] text-[#64748b] font-semibold whitespace-nowrap">{fmtEtDate(p.createdAt)}</span>
                      </td>
                      <td className="px-3 py-3">
                        <Eye className="w-4 h-4 text-[#94a3b8] opacity-0 group-hover:opacity-100 transition-opacity" />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

function ChipRow({ label, options, selected, onToggle }: {
  label: string
  options: { key: string; label: string }[]
  selected: string[]
  onToggle: (v: string) => void
}) {
  return (
    <div className="flex items-center gap-1 flex-wrap">
      <span className="text-[10px] font-extrabold uppercase tracking-[0.6px] text-[#cbd5e1] mr-0.5">{label}</span>
      {options.map((o) => {
        const on = selected.includes(o.key)
        return (
          <button key={o.key} type="button" onClick={() => onToggle(o.key)}
            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors border whitespace-nowrap ${
              on ? 'bg-[#1F7A44] text-white border-[#1F7A44]' : 'bg-white border-[#d8dee9] text-[#64748b] hover:border-[#b8c2d4]'
            }`}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
