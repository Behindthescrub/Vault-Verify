'use client'

// Candidates tab container — two sides of one pipeline:
//   "Prospect links"  where candidates come from (permanent link + channel
//                     links + funnel stats)
//   "My candidates"   the ATS table (filters, timeline, stages, follow-ups)
// Checklists are a SEPARATE flow (their own tab) and stay untouched.

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/lib/client-api'
import type { ProspectListRow } from '@/lib/types'
import { ProspectLinksView } from '@/components/prospect-links-view'
import { CandidatesTable } from '@/components/candidates-table'
import { CandidateEditor } from '@/components/candidate-editor'

type Props = {
  openCandidateId: string | null
  onOpenCandidate: (id: string | null) => void
  aiConfigured: boolean
  aiProviderLabel: string | null
}

type SubTab = 'links' | 'candidates'

export function ProspectsView({ openCandidateId, onOpenCandidate, aiConfigured, aiProviderLabel }: Props) {
  const [subTab, setSubTab] = useState<SubTab>('candidates')
  const [items, setItems] = useState<ProspectListRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [editorOpen, setEditorOpen] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const d = await api<{ prospects: ProspectListRow[] }>('/api/prospects')
      setItems(d.prospects)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load candidates')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  return (
    <div className="max-w-[1100px] mx-auto">
      {/* Sub-tab switch */}
      <div className="flex items-center gap-1 mb-4 rounded-2xl border border-[#eef1f6] bg-white p-1 shadow-[0_4px_16px_rgba(15,23,42,0.05)] w-fit">
        <SubTabButton active={subTab === 'links'} onClick={() => setSubTab('links')} label="Prospect links"
          hint="Where your candidates come from" />
        <SubTabButton active={subTab === 'candidates'} onClick={() => setSubTab('candidates')} label="My candidates"
          hint="Your candidate pipeline" />
      </div>

      {subTab === 'links' ? (
        <ProspectLinksView onChanged={refresh} />
      ) : (
        <CandidatesTable
          items={items}
          loading={loading}
          error={error}
          aiConfigured={aiConfigured}
          aiProviderLabel={aiProviderLabel}
          onOpenCandidate={onOpenCandidate}
          onAddManual={() => setEditorOpen(true)}
          onRefresh={refresh}
        />
      )}

      <CandidateEditor
        open={editorOpen}
        onOpenChange={setEditorOpen}
        onSaved={refresh}
        onOpenCandidate={onOpenCandidate}
      />
    </div>
  )
}

function SubTabButton({ active, onClick, label, hint }: { active: boolean; onClick: () => void; label: string; hint: string }) {
  return (
    <button type="button" onClick={onClick} title={hint}
      className={`h-9 px-4 rounded-xl text-[13px] font-extrabold cursor-pointer transition-colors ${
        active ? 'bg-[#1F7A44] text-white shadow-[0_2px_10px_rgba(31,122,68,0.35)]' : 'text-[#64748b] hover:text-[#0f172a] hover:bg-[#f1f5f9]'
      }`}>
      {label}
    </button>
  )
}
