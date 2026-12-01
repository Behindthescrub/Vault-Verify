// Prospect — the proactive candidate-pipeline channel ("no cold calling").
// Shared between the recruiter view, the public candidate form and the APIs.
//
// The candidate's submitted profile is stored as a single JSON document
// (ProspectData). Availability is stored as a repeating cycle, not a
// calendar: healthcare schedules are usually a 1–4 week rotation
// ("Week A nights M/T/F, Week B days T/S/S, repeats every 2 weeks").

export type DayStatus = 'work_day' | 'work_night' | 'available' | 'off'

export type AvailabilityWeek = {
  shift: 'day' | 'night' | 'evening' | 'rotating'
  window?: string // e.g. "7a–7p"
  days: DayStatus[] // exactly 7, Monday → Sunday
}

export type Availability = {
  mode: 'fixed' | 'cycle' | 'unknown'
  cycleWeeks?: 1 | 2 | 3 | 4
  weeks?: AvailabilityWeek[]
  releaseCadence?: 'weekly' | 'biweekly' | 'monthly' | 'unpredictable'
  openToExtraShifts?: boolean
  timeOffNotes?: string
}

export type LocationPref = {
  city: string
  state: string
  radiusMiles?: number
}

export type ProspectData = {
  firstName: string
  lastName: string
  middleName?: string
  phone?: string
  email?: string
  bestTimeToConnect?: string
  timeZone?: string
  jobTitles?: string
  specialty?: string // legacy single specialty (old submissions)
  specialties?: string[] // quick form: as many as the candidate has
  experienceYears?: number
  settingsWorkedIn?: string[] // Hospital, LTC, Clinic, Home Health, ...
  employmentTypes?: string[] // Contract, Permanent, Ongoing, Locums, Per diem, Travel
  workBasis?: 'full_time' | 'part_time' | 'prn' | 'any'
  shifts?: string[] // Day, Night, Evening, Rotating, Any
  payType?: 'hourly' | 'weekly' | 'monthly' | 'annual' | 'per_shift' | 'per_visit'
  payMode?: 'range' | 'starting_at' | 'up_to' | 'exact' // quick form: how they think about pay
  minPay?: number
  desiredPay?: number
  payFrequency?: 'weekly' | 'biweekly' | 'twice_monthly' | 'monthly' | 'flexible'
  payNegotiable?: boolean
  travelPreference?: 'local' | 'travel' | 'relocate'
  openToTravelAnywhere?: boolean // quick form: will go anywhere with better pay
  locations?: LocationPref[]
  bestContactMethod?: 'text' | 'call' | 'email' | 'other' // quick form
  bestContactOther?: string // free text when method is 'other' (WhatsApp, Discord…)
  availability?: Availability
  startDate?: string // yyyy-mm-dd
  notes?: string
  consent?: boolean
}

// ─── Option lists (shared by form + recruiter detail view) ──────────

export const EMPLOYMENT_TYPE_OPTIONS = ['Contract', 'Permanent', 'Ongoing', 'Locums', 'Per diem', 'Travel']
export const SHIFT_OPTIONS = ['Day', 'Night', 'Evening', 'Rotating', 'Any']
export const WORK_SETTING_OPTIONS = ['Hospital', 'ICU', 'ER', 'LTC / SNF', 'Clinic', 'Home Health', 'Outpatient', 'Rehab', 'Telehealth', 'Other']
export const PAY_TYPE_LABELS: Record<string, string> = {
  hourly: 'Hourly',
  weekly: 'Weekly',
  monthly: 'Monthly',
  annual: 'Annual',
  per_shift: 'Per shift',
  per_visit: 'Per visit',
}
export const PAY_FREQUENCY_LABELS: Record<string, string> = {
  weekly: 'Weekly',
  biweekly: 'Biweekly',
  twice_monthly: 'Twice a month',
  monthly: 'Monthly',
  flexible: 'Flexible',
}
export const WORK_BASIS_LABELS: Record<string, string> = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  prn: 'PRN',
  any: 'Open to any',
}
export const TRAVEL_LABELS: Record<string, string> = {
  local: 'Local only',
  travel: 'Willing to travel',
  relocate: 'Open to relocate',
}

// How the quick form asks about pay — one unit + one mode + 1–2 numbers.
export const PAY_MODE_LABELS: Record<string, string> = {
  range: 'Range',
  starting_at: 'Starting at',
  up_to: 'Up to',
  exact: 'Exact pay',
}

export const PAY_UNIT_OPTIONS: [string, string][] = [
  ['hourly', 'Per hour'],
  ['weekly', 'Per week'],
]

export const PAY_UNIT_SHORT: Record<string, string> = {
  hourly: '/hr',
  weekly: '/wk',
  monthly: '/mo',
  annual: '/yr',
  per_shift: '/shift',
  per_visit: '/visit',
}

export const BEST_CONTACT_LABELS: Record<string, string> = {
  text: 'Text',
  call: 'Call',
  email: 'Email',
  other: 'Other',
}

// US states (+ DC) — the quick form's state selector is US-only by design.
export const US_STATES: [string, string][] = [
  ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'],
  ['CA', 'California'], ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'],
  ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'],
  ['IL', 'Illinois'], ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'],
  ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['ME', 'Maine'], ['MD', 'Maryland'],
  ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MS', 'Mississippi'],
  ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'],
  ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'],
  ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'],
  ['OR', 'Oregon'], ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'],
  ['SD', 'South Dakota'], ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'],
  ['VT', 'Vermont'], ['VA', 'Virginia'], ['WA', 'Washington'], ['WV', 'West Virginia'],
  ['WI', 'Wisconsin'], ['WY', 'Wyoming'], ['DC', 'Washington, DC'],
]
export const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const DAY_STATUS_LABELS: Record<DayStatus, string> = {
  work_day: 'Working · day shift',
  work_night: 'Working · night shift',
  available: 'Available to work',
  off: 'Off / unavailable',
}

// ─── Derived summaries (recruiter list cards + detail view) ──────────

export function prospectName(p: { candidateName?: string | null; dataJson?: string | null }): string {
  if (p.candidateName) return p.candidateName
  try {
    const d = p.dataJson ? (JSON.parse(p.dataJson) as ProspectData) : null
    if (d?.firstName || d?.lastName) return `${d.firstName ?? ''} ${d.lastName ?? ''}`.trim()
  } catch { /* ignore */ }
  return ''
}

// Specialties as one displayable line — new multi-value submissions first,
// legacy single specialty as fallback.
export function specialtySummary(d?: ProspectData | null): string {
  if (!d) return ''
  const many = (d.specialties ?? []).map((s) => s.trim()).filter(Boolean)
  if (many.length > 0) return many.join(', ')
  return (d.specialty ?? '').trim()
}

// "Text" / "Other — WhatsApp"
export function bestContactSummary(d?: ProspectData | null): string {
  if (!d?.bestContactMethod) return ''
  const label = BEST_CONTACT_LABELS[d.bestContactMethod] ?? d.bestContactMethod
  if (d.bestContactMethod === 'other' && d.bestContactOther?.trim()) {
    return `${label} — ${d.bestContactOther.trim()}`
  }
  return label
}

export function paySummary(d?: ProspectData | null): string {
  if (!d) return ''
  const hasMin = d.minPay != null && d.minPay > 0
  const hasDesired = d.desiredPay != null && d.desiredPay > 0
  if (!hasMin && !hasDesired) return '' // no numbers — nothing to show on cards
  const unit = d.payType ? PAY_UNIT_SHORT[d.payType] ?? ` ${PAY_TYPE_LABELS[d.payType]?.toLowerCase() ?? ''}` : ''
  // New quick-form modes render exactly how the candidate answered.
  if (d.payMode === 'up_to' && hasDesired) return `up to $${fmtNum(d.desiredPay!)}${unit}`
  if (d.payMode === 'starting_at' && hasMin) return `$${fmtNum(d.minPay!)}+${unit}`
  if (hasMin && hasDesired) {
    if (d.payMode === 'exact' || d.minPay === d.desiredPay) return `$${fmtNum(d.minPay!)}${unit}`
    return `$${fmtNum(d.minPay!)}–$${fmtNum(d.desiredPay!)}${unit}`
  }
  if (hasMin) return `$${fmtNum(d.minPay!)}+${unit}`
  return `~$${fmtNum(d.desiredPay!)}${unit}`
}

function fmtNum(n: number): string {
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 })
}

export function locationsSummary(d?: ProspectData | null): string {
  if (!d?.locations || d.locations.length === 0) return ''
  return d.locations
    .map((l) => `${l.city}${l.state ? ', ' + l.state : ''}${l.radiusMiles ? ` (${l.radiusMiles} mi)` : ''}`)
    .join(' · ')
}

// "2-week cycle: A Mon/Tue/Fri nights · B Tue/Sat/Sun days" or
// "Same every week: Mon/Tue/Fri nights" or "Schedule not released (biweekly)"
export function availabilitySummary(a?: Availability | null): string {
  if (!a) return ''
  if (a.mode === 'unknown') {
    const cad = a.releaseCadence === 'biweekly' ? 'every 2 weeks' : a.releaseCadence === 'monthly' ? 'monthly' : a.releaseCadence === 'weekly' ? 'weekly' : 'unpredictably'
    return `Schedule not released (${cad})`
  }
  const weeks = a.weeks ?? []
  const dayBits = (w: AvailabilityWeek) =>
    w.days.map((s, i) => (s === 'work_day' || s === 'work_night' ? DAY_LABELS[i] : null)).filter(Boolean).join('/')
  const shiftBit = (w: AvailabilityWeek) => (w.shift === 'night' ? 'nights' : w.shift === 'evening' ? 'evenings' : w.shift === 'rotating' ? 'rotating' : 'days')
  if (a.mode === 'fixed' && weeks[0]) {
    return `Every week: ${dayBits(weeks[0]) || '—'} ${shiftBit(weeks[0])}`
  }
  if (a.mode === 'cycle' && weeks.length > 0) {
    const n = weeks.length
    const bits = weeks.map((w, i) => `${String.fromCharCode(65 + i)} ${dayBits(w) || '—'} ${shiftBit(w)}`)
    return `${n}-week cycle: ${bits.join(' · ')}${a.openToExtraShifts ? ' · open to extra shifts' : ''}`
  }
  return ''
}

// Zod-style validation for the submit API lives in the route; this file is
// intentionally framework-free so both client and server can import it.
