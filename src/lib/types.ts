// Shared client-side types.
export type AppUser = {
  id: string
  email: string
  name: string | null
  company: string | null
  role: string
}

export type UserSettings = {
  userId: string
  companyName: string | null
  companyLogoUrl: string | null
  defaultOnboardingPct: number
  minW2: number
  otEnabled: boolean
  // BYOK AI assistant (masked — the raw key never leaves the server)
  aiProvider: string | null
  aiApiKeySet: boolean
  aiApiKeyMasked: string | null
  aiProviderLabel: string | null
}

export type ChecklistSummary = {
  id: string
  title: string
  templateLabel: string
  candidateName: string | null
  candidateEmail: string | null
  candidatePhone: string | null
  status: 'draft' | 'sent' | 'submitted'
  submittedVia: string | null
  avgRating: number | null
  hasResponse: boolean
  inviteSentAt: string | null
  createdAt: string
  skillCount: number
}

export type ChecklistDetail = {
  id: string
  title: string
  templateLabel: string
  candidateName: string | null
  candidateEmail: string | null
  candidatePhone: string | null
  status: 'draft' | 'sent' | 'submitted'
  submittedVia: string | null
  token: string
  items: { category: string; skills: { name: string; questionType: string; hasNaOption: boolean }[] }[]
  ratings: Record<string, number | 'na' | 'yes' | 'no' | string> | null
  lastPerformed: Record<string, '3m' | '6m' | '6m+' | 'na'> | null
  additional: { experienceYears: number | null; answers: Record<string, string> } | null
  avgRating: number | null
  signedName: string | null
  printedName: string | null
  validUntil: string | null
  completedAt: string | null
  inviteSentAt: string | null
  createdAt: string
}

export type SavedCalculation = {
  id: string
  name: string
  inputs: Record<string, unknown>
  results: Record<string, unknown>
  createdAt: string
}

export type PlatformSettingsView = {
  brevoApiKeyMasked: string
  brevoApiKeySet: boolean
  brevoSenderEmail: string
  brevoSenderName: string
  emailTestMode: boolean
  gsaApiKeyMasked: string
  gsaApiKeySet: boolean
  idleTimeoutHours: number
}

export type EmailTemplateView = {
  key: string
  name: string
  description: string
  automated: boolean
  purpose: string
  subject: string
  preheader: string
  bodyHtml: string
  isActive: boolean
  updatedAt: string
  sampleVars: Record<string, string>
}

// ─── Superadmin: platform-wide data ──────────────────────────────────

export type AdminOverview = {
  users: number
  checklists: number
  drafts: number
  sent: number
  submitted: number
  responses: number
  avgRating: number | null
  calculations: number
  emailsSent: number
  emailsTestMode: number
  emailsFailed: number
}

export type AdminRecentSignup = {
  id: string
  email: string
  company: string | null
  createdAt: string
}

export type AdminRecentSubmission = {
  id: string
  title: string
  candidateName: string | null
  templateLabel: string
  avgRating: number | null
  completedAt: string
  ownerEmail: string
}

export type AdminChecklistRow = {
  id: string
  title: string
  templateLabel: string
  candidateName: string | null
  candidateEmail: string | null
  candidatePhone: string | null
  status: 'draft' | 'sent' | 'submitted'
  submittedVia: string | null
  avgRating: number | null
  completedAt: string | null
  skillCount: number
  ownerEmail: string
  ownerCompany: string | null
  createdAt: string
  updatedAt: string
}

export type AdminChecklistDetail = ChecklistDetail & {
  ownerEmail: string
  ownerCompany: string | null
}

export type AdminCalculationRow = {
  id: string
  name: string
  ownerEmail: string
  billRate: number | null
  createdAt: string
}

export type AdminUserRow = {
  id: string
  email: string
  name: string | null
  company: string | null
  role: string
  createdAt: string
  checklistCount: number
  calculationCount: number
  prospectCount: number
  activeSessions: number
  online: boolean
  lastSeenAt: string | null
  lastSessionActivityAt: string | null
}

// Master candidate data (superadmin "farming" view) — every farmed
// candidate across all recruiters, with the source of entry tagged.
export type AdminCandidateRow = {
  id: string
  kind: 'checklist' | 'prospect'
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
  createdAt: string
  activityAt: string | null
}

export type AdminCandidatesStats = {
  total: number
  checklists: number
  checklistsCompleted: number
  prospects: number
  prospectLinks: number
  manualAdds: number
  thisWeek: number
}

// ─── ATS (candidates + prospect links + follow-ups) ─────────────────

export type ProspectListRow = {
  id: string
  token: string
  source: string // link | manual
  channel: string // primary | linkedin | whatsapp | facebook | sms | email | other | manual | earlier
  label: string | null
  candidateName: string | null
  candidateEmail: string | null
  candidatePhone: string | null
  interest: string | null
  remarks: string
  status: string // legacy
  stage: string
  lastContactedAt: string | null
  lastViewedAt: string | null
  nextFollowUpAt: string | null
  data: import('./prospect').ProspectData | null
  hasResume: boolean
  resumeFilename: string | null
  resumeSize: number | null
  submittedAt: string | null
  createdAt: string
}

export type ProspectNoteRow = {
  id: string
  kind: string // note | contact | stage | system
  body: string
  contactedAt: string
  createdAt: string
}

export type StageHistoryRow = {
  id: string
  fromStage: string | null
  toStage: string
  note: string | null
  createdAt: string
}

export type ProspectDetailRow = ProspectListRow & {
  notes: ProspectNoteRow[]
  stageHistory: StageHistoryRow[]
  followUps: FollowUpRow[]
  opens: {
    total: number
    firstAt: string | null
    lastAt: string | null
    places: { label: string; count: number }[]
  } | null
}

export type LinkLocationRow = {
  country: string
  countryCode: string | null
  opens: number
  cities: { city: string; opens: number }[]
}

export type ProspectLinkRow = {
  id: string
  token: string
  channel: string // primary | linkedin | whatsapp | facebook | sms | email | other
  label: string | null
  views: number
  submissions: number
  resumes: number
  phone: number
  email: number
  both: number
  lastViewedAt: string | null
  archivedAt: string | null
  createdAt: string
  openLocations: LinkLocationRow[]
}

export type ProspectLinksOverall = {
  opens: number
  submissions: number
  resumes: number
  phone: number
  email: number
  both: number
  lastViewedAt: string | null
  unattributed: number
  openLocations: LinkLocationRow[]
}

export type FollowUpRow = {
  id: string
  title: string
  notes: string | null
  dueAt: string
  doneAt: string | null
  source: string // manual | ai-suggested | system
  prospectId: string | null
  prospectName?: string | null
  prospectStage?: string | null
}

export type FollowUpNudge = {
  prospectId: string
  candidateName: string
  lastContactedAt: string
  daysSince: number
  message: string
}

export type DuplicateMatchRow = {
  id: string
  candidateName: string | null
  candidateEmail: string | null
  candidatePhone: string | null
  stage: string
  createdAt: string
  submittedAt: string | null
  matchedOn: 'phone' | 'email'
}
