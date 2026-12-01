// Server-only. Builds the superadmin master candidate list ("farming"
// view): every farmed candidate across ALL recruiter accounts with the
// source of entry tagged. Shared by /api/admin/candidates and its CSV export.
import { db } from '@/lib/db'
import { paySummary, locationsSummary, availabilitySummary, specialtySummary, type ProspectData } from '@/lib/prospect'
import { STAGE_LABELS, type Stage } from '@/lib/pipeline'

export type AdminCandidateKind = 'checklist' | 'prospect'

export type AdminCandidateRow = {
  id: string
  kind: AdminCandidateKind
  source: string // checklist | checklist_manual | prospect_link | prospect_manual
  sourceLabel: string
  name: string
  email: string | null
  phone: string | null
  jobTitle: string | null
  specialty: string | null
  experienceYears: number | null
  pay: string
  locations: string
  availability: string
  hasResume: boolean
  status: string
  statusLabel: string
  avgRating: number | null
  notes: string
  recruiterEmail: string
  recruiterCompany: string | null
  createdAt: Date
  activityAt: Date | null
}

export const SOURCE_LABELS: Record<string, string> = {
  checklist: 'Skills checklist',
  checklist_manual: 'Skills checklist · manual entry',
  prospect_link: 'Prospect link',
  prospect_manual: 'Manual add',
}

const CHECKLIST_STATUS_LABELS: Record<string, string> = {
  draft: 'Draft', sent: 'Awaiting', submitted: 'Completed',
}
const PROSPECT_STATUS_LABELS: Record<string, string> = {
  created: 'Awaiting', sent: 'Awaiting', viewed: 'Awaiting',
  submitted: 'New', contacted: 'Contacted', archived: 'Archived',
}

// ATS stage labels (source of truth for prospects since the ATS upgrade)
function prospectStatusLabel(p: { stage: string; status: string }): string {
  const stage = STAGE_LABELS[p.stage as Stage]
  if (stage && p.stage !== 'new') return stage
  return PROSPECT_STATUS_LABELS[p.status] ?? p.stage
}

export async function buildCandidateRows(): Promise<AdminCandidateRow[]> {
  const [checklists, prospects] = await Promise.all([
    db.checklist.findMany({
      select: {
        id: true, title: true, templateLabel: true, candidateName: true,
        candidateEmail: true, candidatePhone: true, status: true, submittedVia: true,
        createdAt: true,
        response: { select: { avgRating: true, completedAt: true, additionalJson: true } },
        user: { select: { email: true, company: true } },
      },
    }),
    db.prospect.findMany({
      select: {
        id: true, source: true, candidateName: true, candidateEmail: true,
        candidatePhone: true, dataJson: true, stage: true, status: true, submittedAt: true,
        createdAt: true, resumeFilename: true,
        user: { select: { email: true, company: true } },
      },
    }),
  ])

  const rows: AdminCandidateRow[] = []

  for (const c of checklists) {
    // templateLabel is "Profession | Job Title | Specialty"
    const parts = c.templateLabel.split('|').map((s) => s.trim())
    let experienceYears: number | null = null
    try {
      const add = c.response?.additionalJson
        ? (JSON.parse(c.response.additionalJson) as { experienceYears?: number | null })
        : null
      experienceYears = add?.experienceYears ?? null
    } catch { /* ignore */ }
    const source = c.submittedVia === 'manual' ? 'checklist_manual' : 'checklist'
    rows.push({
      id: c.id,
      kind: 'checklist',
      source,
      sourceLabel: SOURCE_LABELS[source],
      name: c.candidateName?.trim() || '(unnamed candidate)',
      email: c.candidateEmail,
      phone: c.candidatePhone,
      jobTitle: parts[1] ?? null,
      specialty: parts[2] ?? null,
      experienceYears,
      pay: '',
      locations: '',
      availability: '',
      hasResume: false,
      status: c.status,
      statusLabel: CHECKLIST_STATUS_LABELS[c.status] ?? c.status,
      avgRating: c.response?.avgRating ?? null,
      notes: '',
      recruiterEmail: c.user.email,
      recruiterCompany: c.user.company,
      createdAt: c.createdAt,
      activityAt: c.response?.completedAt ?? null,
    })
  }

  for (const p of prospects) {
    let d: ProspectData | null = null
    try { d = p.dataJson ? (JSON.parse(p.dataJson) as ProspectData) : null } catch { /* ignore */ }
    const source = p.source === 'manual' ? 'prospect_manual' : 'prospect_link'
    rows.push({
      id: p.id,
      kind: 'prospect',
      source,
      sourceLabel: SOURCE_LABELS[source],
      name: p.candidateName?.trim() || '(unnamed candidate)',
      email: p.candidateEmail ?? d?.email ?? null,
      phone: p.candidatePhone ?? d?.phone ?? null,
      jobTitle: d?.jobTitles ?? null,
      specialty: specialtySummary(d) || null,
      experienceYears: d?.experienceYears ?? null,
      pay: paySummary(d),
      locations: locationsSummary(d),
      availability: availabilitySummary(d?.availability ?? null),
      hasResume: !!p.resumeFilename,
      status: p.stage,
      statusLabel: prospectStatusLabel(p),
      avgRating: null,
      notes: d?.notes ?? '',
      recruiterEmail: p.user.email,
      recruiterCompany: p.user.company,
      createdAt: p.createdAt,
      activityAt: p.submittedAt ?? null,
    })
  }

  rows.sort((a, b) => {
    const at = a.activityAt ?? a.createdAt
    const bt = b.activityAt ?? b.createdAt
    return bt.getTime() - at.getTime()
  })
  return rows
}
