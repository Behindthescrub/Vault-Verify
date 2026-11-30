'use client'

// The smart box at the top of My candidates.
// Two deterministic-first flows, zero AI dependency:
//   PASTE — paste a raw candidate line; the local parser extracts email,
//           phone, date, profession, city/state/zip, name; the server checks
//           for duplicates (pure DB) and offers merge-or-create. AI (BYOK,
//           optional) only fills what the local parser could not.
//   ASK   — "Pharmacist in AZ" → deterministic filters applied to the table.
//           AI fallback only if nothing could be extracted locally.
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/client-api'
import type { DuplicateMatchRow, ProspectListRow } from '@/lib/types'
import { STAGE_LABELS, type Stage } from '@/lib/pipeline'
import { fmtEtDate } from '@/lib/est-time'
import type { ParsedCandidate } from '@/lib/candidate-parse'
import type { CandidateQuery } from '@/lib/query-parse'
import {
  AlertTriangle, ArrowRight, ClipboardPaste, CornerDownLeft, Loader2, Merge, Search, Sparkles, UserPlus, Wand2, X,
} from 'lucide-react'

type Props = {
  aiConfigured: boolean
  aiProviderLabel: string | null
  onCandidateAdded: () => void
  onOpenCandidate: (id: string) => void
  onQuery: (q: CandidateQuery | null) => void
  existingCount: number
  matchCount: number | null
}

export function AiAssistBox({ aiConfigured, aiProviderLabel, onCandidateAdded, onOpenCandidate, onQuery, existingCount, matchCount }: Props) {
  const [mode, setMode] = useState<'paste' | 'ask'>('paste')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // paste-flow state
  const [parsed, setParsed] = useState<ParsedCandidate | null>(null)
  const [duplicates, setDuplicates] = useState<DuplicateMatchRow[]>([])
  const [aiUsed, setAiUsed] = useState(false)
  const [saving, setSaving] = useState<'new' | 'merge' | null>(null)
  const [savedMsg, setSavedMsg] = useState('')

  // ask-flow state
  const [query, setQuery] = useState<CandidateQuery | null>(null)

  function reset() {
    setParsed(null)
    setDuplicates([])
    setAiUsed(false)
    setQuery(null)
    setError('')
    setSavedMsg('')
  }

  async function run() {
    const t = text.trim()
    if (t.length < 3) {
      setError(mode === 'paste' ? 'Paste the candidate info first.' : 'Type a question first.')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (mode === 'paste') {
        const d = await api<{ parsed: ParsedCandidate; aiUsed: boolean; duplicates: DuplicateMatchRow[] }>('/api/ai/parse', {
          method: 'POST',
          body: JSON.stringify({ text: t }),
        })
        setParsed(d.parsed)
        setDuplicates(d.duplicates)
        setAiUsed(d.aiUsed)
      } else {
        const d = await api<{ query: CandidateQuery; aiUsed: boolean }>('/api/ai/query', {
          method: 'POST',
          body: JSON.stringify({ q: t }),
        })
        setQuery(d.query)
        onQuery(d.query)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  async function saveNew() {
    if (!parsed) return
    setSaving('new')
    setError('')
    try {
      const data: Record<string, unknown> = {}
      if (parsed.profession) data.jobTitles = parsed.profession
      if (parsed.city || parsed.state) {
        data.locations = [{ city: parsed.city ?? '', state: parsed.state ?? '' }]
      }
      const d = await api<{ prospect: { id: string }; duplicates?: unknown[] }>('/api/prospects', {
        method: 'POST',
        body: JSON.stringify({
          name: parsed.name ?? 'Unknown candidate',
          phone: parsed.phone ?? undefined,
          email: parsed.email ?? undefined,
          interest: parsed.interest ?? undefined,
          remarks: [parsed.notes, parsed.dateFound ? `Source line dated ${parsed.dateFound}` : null, parsed.zip ? `ZIP ${parsed.zip}` : null]
            .filter(Boolean).join(' · ') || undefined,
          data: Object.keys(data).length ? data : undefined,
        }),
      })
      setSavedMsg('Candidate added.')
      setText('')
      setParsed(null)
      setDuplicates([])
      onCandidateAdded()
      if (d.prospect?.id) onOpenCandidate(d.prospect.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to add')
    } finally {
      setSaving(null)
    }
  }

  async function mergeInto(dup: DuplicateMatchRow) {
    if (!parsed) return
    setSaving('merge')
    setError('')
    try {
      await api(`/api/prospects/${dup.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          absorb: {
            ...(parsed.name ? { name: parsed.name } : {}),
            ...(parsed.phone ? { phone: parsed.phone } : {}),
            ...(parsed.email ? { email: parsed.email } : {}),
            ...(parsed.interest ? { interest: parsed.interest } : {}),
            data: parsed.profession || parsed.city || parsed.state
              ? {
                  ...(parsed.profession ? { jobTitles: parsed.profession } : {}),
                  ...(parsed.city || parsed.state
                    ? { locations: [{ city: parsed.city ?? '', state: parsed.state ?? '' }] }
                    : {}),
                }
              : undefined,
            note: `Merged pasted line: ${text.trim().slice(0, 500)}`,
            noteKind: 'note',
          },
        }),
      })
      setSavedMsg(`Merged into ${dup.candidateName ?? 'candidate'}.`)
      setText('')
      setParsed(null)
      setDuplicates([])
      onCandidateAdded()
      onOpenCandidate(dup.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to merge')
    } finally {
      setSaving(null)
    }
  }

  const hasParsed = !!parsed

  return (
    <div className="rounded-3xl border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08)] mb-4 overflow-hidden">
      {/* Mode switch */}
      <div className="flex items-center gap-1 px-3 pt-3">
        <ModeChip active={mode === 'paste'} onClick={() => { setMode('paste'); reset(); onQuery(null); }}
          icon={<ClipboardPaste className="w-3.5 h-3.5" />} label="Paste candidate data" />
        <ModeChip active={mode === 'ask'} onClick={() => { setMode('ask'); reset(); onQuery(null); }}
          icon={<Search className="w-3.5 h-3.5" />} label="Ask a question" />
        <span className="flex-1" />
        <span className={`hidden sm:inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wide px-2 py-1 rounded-md border mr-1 ${
          aiConfigured ? 'bg-[#E9F5EC] border-[#CBE8D6] text-[#1E6B3C]' : 'bg-[#f8fafc] border-[#e2e8f0] text-[#94a3b8]'
        }`} title={aiConfigured ? `${aiProviderLabel} key saved — AI assists parsing when needed` : 'No AI key saved — everything runs locally'}>
          <Sparkles className="w-3 h-3" />
          {aiConfigured ? `AI on · ${aiProviderLabel}` : 'Local mode'}
        </span>
      </div>

      {/* Input */}
      <div className="p-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            {mode === 'paste'
              ? <ClipboardPaste className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              : <Search className="w-4 h-4 text-[#94a3b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />}
            <Input
              value={text}
              onChange={(e) => { setText(e.target.value); if (hasParsed || query) { reset(); onQuery(null) } }}
              onKeyDown={(e) => { if (e.key === 'Enter') run() }}
              placeholder={mode === 'paste'
                ? 'Paste anything — e.g. 11/23/2026  Krystal Wright  krystalwrightlpn@icloud.com  (937) 361-3332  LPN  REYNOLDSBURG 43068 OH'
                : 'e.g. Pharmacist in AZ · LPN Ohio open to travel · night shift RNs'}
              className="h-11 pl-9 text-[13px]"
              data-testid="ai-input"
            />
          </div>
          <Button onClick={run} disabled={busy} className="h-11 font-bold gap-2 px-4 shrink-0"
            style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }} data-testid="ai-run">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === 'paste' ? <Wand2 className="w-4 h-4" /> : <CornerDownLeft className="w-4 h-4" />}
            {mode === 'paste' ? 'Extract' : 'Search'}
          </Button>
        </div>

        {error && <div className="mt-2.5 text-[12.5px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3 py-2">{error}</div>}
        {savedMsg && (
          <div className="mt-2.5 text-[12.5px] font-semibold text-[#1E6B3C] bg-[#E9F5EC] border-l-[3px] border-[#9DDBB6] rounded-md px-3 py-2 flex items-center gap-2">
            <Merge className="w-3.5 h-3.5" /> {savedMsg}
          </div>
        )}

        {/* Parsed preview */}
        {hasParsed && (
          <div className="mt-3 rounded-2xl border border-[#eaeef5] bg-[#fafbff] p-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-[11px] font-extrabold uppercase tracking-[0.7px] text-[#334155] flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-[#1F7A44]" /> Extracted locally{aiUsed ? ' + AI cleanup' : ' — check & fix anything'}
              </span>
              <button type="button" className="text-[11px] font-bold text-[#94a3b8] hover:text-[#64748b] inline-flex items-center gap-1 cursor-pointer"
                onClick={() => { setParsed(null); setDuplicates([]); setAiUsed(false) }}>
                <X className="w-3.5 h-3.5" /> dismiss
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-2.5">
              <ParsedField label="Name" value={parsed.name} editable onChange={(v) => setParsed({ ...parsed, name: v })} />
              <ParsedField label="Phone" value={parsed.phone} editable onChange={(v) => setParsed({ ...parsed, phone: v })} />
              <ParsedField label="Email" value={parsed.email} editable onChange={(v) => setParsed({ ...parsed, email: v })} />
              <ParsedField label="Role" value={parsed.profession} editable onChange={(v) => setParsed({ ...parsed, profession: v })} />
              <ParsedField label="City" value={parsed.city} editable onChange={(v) => setParsed({ ...parsed, city: v })} />
              <ParsedField label="State" value={parsed.state} editable onChange={(v) => setParsed({ ...parsed, state: v.toUpperCase().slice(0, 2) })} />
              <ParsedField label="ZIP" value={parsed.zip} editable onChange={(v) => setParsed({ ...parsed, zip: v })} />
              <ParsedField label="Date on line" value={parsed.dateFound} />
            </div>
            {parsed.interest && (
              <div className="mt-2 text-[12px] text-[#334155] bg-white border border-[#e2e8f0] rounded-xl px-3 py-2 font-semibold">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#94a3b8] mr-2">Opportunity</span>
                {parsed.interest}
              </div>
            )}
            {parsed.notes && (
              <div className="mt-2 text-[12px] text-[#64748b] leading-relaxed">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#94a3b8] mr-2">Leftover (goes to remarks)</span>
                {parsed.notes}
              </div>
            )}

            {/* Duplicate banner */}
            {duplicates.length > 0 && (
              <div className="mt-3 rounded-xl border border-[#fde68a] bg-[#fffbeb] px-3.5 py-3" data-testid="dup-banner">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#92400e] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-extrabold text-[#92400e]">
                      Existing candidate found — same {duplicates[0].matchedOn}
                    </div>
                    {duplicates.map((d) => (
                      <div key={d.id} className="text-[12px] text-[#78350f] mt-1">
                        {d.candidateName ?? 'Unnamed'} · {STAGE_LABELS[d.stage as Stage] ?? d.stage} · added {fmtEtDate(d.createdAt)}
                        {' '}({d.candidateEmail ?? d.candidatePhone ?? 'no contact'})
                      </div>
                    ))}
                    <div className="text-[11.5px] text-[#a16207] font-semibold mt-1">Merge this info into them, or create a separate candidate?</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                  <Button size="sm" className="h-8 font-bold gap-1.5"
                    style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }} disabled={!!saving}
                    onClick={() => mergeInto(duplicates[0])} data-testid="dup-merge">
                    {saving === 'merge' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Merge className="w-3.5 h-3.5" />}
                    Merge into {duplicates[0].candidateName?.split(' ')[0] ?? 'existing'}
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 font-bold gap-1.5" disabled={!!saving}
                    onClick={saveNew} data-testid="dup-create-new">
                    {saving === 'new' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                    Create new candidate
                  </Button>
                </div>
              </div>
            )}

            {/* No duplicates → single save button */}
            {duplicates.length === 0 && (
              <div className="mt-3 flex items-center gap-2">
                <Button size="sm" className="h-9 font-bold gap-1.5" disabled={!!saving} onClick={saveNew} data-testid="ai-save">
                  {saving === 'new' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserPlus className="w-3.5 h-3.5" />}
                  Add candidate
                </Button>
                <span className="text-[11px] text-[#94a3b8]">You can fix anything on their profile after adding.</span>
              </div>
            )}
          </div>
        )}

        {/* Ask result */}
        {query && (
          <div className="mt-3 rounded-2xl border border-[#eaeef5] bg-[#fafbff] p-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[12px] text-[#334155] font-semibold flex items-center gap-1.5 flex-wrap">
                <span className="text-[10.5px] font-extrabold uppercase tracking-wide text-[#94a3b8]">Filters</span>
                {query.profession && <FilterChip>{query.profession}</FilterChip>}
                {query.states.map((s) => <FilterChip key={s}>{s}</FilterChip>)}
                {query.minPay != null && <FilterChip>${query.minPay}{query.payType === 'weekly' ? '/wk' : '/hr'}+</FilterChip>}
                {query.travel && <FilterChip>{query.travel === 'travel' ? 'willing to travel' : 'relocate'}</FilterChip>}
                {query.shifts.map((s) => <FilterChip key={s}>{s} shift</FilterChip>)}
                {query.keywords.map((k) => <FilterChip key={k}>{k}</FilterChip>)}
              </div>
              <button type="button" className="text-[11px] font-bold text-[#94a3b8] hover:text-[#64748b] inline-flex items-center gap-1 cursor-pointer"
                onClick={() => { setQuery(null); onQuery(null); setText('') }}>
                <X className="w-3.5 h-3.5" /> clear
              </button>
            </div>
            {matchCount != null && (
              <div className="mt-2 text-[12px] font-bold text-[#1E6B3C] flex items-center gap-1.5">
                <ArrowRight className="w-3.5 h-3.5" /> {matchCount} of {existingCount} candidates match — table below is filtered
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function ModeChip({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: React.ReactNode; label: string }) {
  return (
    <button type="button" onClick={onClick}
      className={`h-8 px-3 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
        active ? 'bg-[#E9F5EC] border border-[#9DDBB6] text-[#1E6B3C]' : 'text-[#64748b] hover:bg-[#f1f5f9] border border-transparent'
      }`}>
      {icon}{label}
    </button>
  )
}

function FilterChip({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-[11px] font-extrabold bg-[#E9F5EC] border border-[#CBE8D6] text-[#1E6B3C] px-2 py-0.5 rounded-md">{children}</span>
  )
}

function ParsedField({ label, value, editable, onChange }: {
  label: string
  value: string | null
  editable?: boolean
  onChange?: (v: string) => void
}) {
  return (
    <div>
      <span className="block text-[9.5px] font-extrabold uppercase tracking-[0.6px] text-[#94a3b8]">{label}</span>
      {editable && onChange ? (
        <input
          value={value ?? ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="—"
          className="w-full h-9 mt-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 text-[12.5px] font-bold text-[#0f172a] outline-none focus:border-[#1F7A44] focus:ring-2 focus:ring-[rgba(31,122,68,0.12)]"
        />
      ) : (
        <div className="h-9 mt-1 rounded-lg border border-transparent bg-white/60 px-2.5 leading-9 text-[12.5px] font-bold text-[#334155] truncate">{value ?? '—'}</div>
      )}
    </div>
  )
}
