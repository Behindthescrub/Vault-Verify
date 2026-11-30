// Deterministic natural-language candidate search parser — zero AI.
// "Pharmacist in AZ" / "LPN Ohio open to travel $45+" → structured filters
// that the client applies to the loaded candidate rows. Only if NOTHING can
// be extracted deterministically (and the recruiter saved an AI key) does
// the server route make a single AI fallback call.

import { findProfession, professionMatches, PROFESSIONS } from './professions'
import { US_STATES } from './candidate-parse'

export type CandidateQuery = {
  profession: string | null // canonical, e.g. "Pharmacist"
  states: string[] // ["AZ"]
  minPay: number | null
  payType: 'hourly' | 'weekly' | null
  travel: 'travel' | 'relocate' | null
  shifts: string[] // Day | Night | Evening | Rotating
  keywords: string[] // extra words to match anywhere
}

export function parseQueryDeterministic(q: string): CandidateQuery {
  const raw = q.trim()
  const lower = raw.toLowerCase()

  // profession
  let profession: string | null = null
  const pf = findProfession(raw)
  if (pf) profession = pf.entry.canonical

  // states — codes ("AZ") and full names ("Arizona")
  const states: string[] = []
  for (const [code, full] of Object.entries(US_STATES)) {
    const codeRe = new RegExp(`\\b${code}\\b`)
    const fullRe = new RegExp(`\\b${full}\\b`, 'i')
    if (codeRe.test(raw) || fullRe.test(raw)) states.push(code)
  }

  // pay — "$45", "$45+", "45/hr", "$1,200/week"
  let minPay: number | null = null
  let payType: 'hourly' | 'weekly' | null = null
  const pm = lower.match(/\$?\s*(\d[\d,]*)\s*(?:\/|per\s*)?(hr|hour|hourly|week|weekly)?/)
  if (pm && /[$]|\d/.test(pm[0]) && (pm[0].includes('$') || (pm[2] && /hr|hour/.test(pm[2])))) {
    const n = Number(pm[1].replace(/,/g, ''))
    if (n >= 5 && n <= 100000) {
      minPay = n
      payType = pm[2] && /week/.test(pm[2]) ? 'weekly' : n <= 500 ? 'hourly' : 'weekly'
    }
  }

  // travel
  let travel: 'travel' | 'relocate' | null = null
  if (/\brelocat/i.test(raw)) travel = 'relocate'
  else if (/\btravel/i.test(raw)) travel = 'travel'

  // shifts
  const shifts: string[] = []
  if (/\bnight/i.test(raw)) shifts.push('Night')
  if (/\bday\b/i.test(raw)) shifts.push('Day')
  if (/\bevening/i.test(raw)) shifts.push('Evening')
  if (/\brotating/i.test(raw)) shifts.push('Rotating')

  // keywords — meaningful words left after stripping the ones we consumed
  const stop = new Set([
    'in', 'at', 'near', 'around', 'from', 'the', 'a', 'an', 'and', 'or', 'to', 'for',
    'with', 'who', 'that', 'is', 'are', 'was', 'show', 'find', 'me', 'all', 'any',
    'open', 'looking', 'wants', 'want', 'candidates', 'candidate', 'people', 'person',
    'state', 'area', 'region', 'of', 'my', 'a', 'i', 'need', 'have', 'get', 'give',
    'openings', 'jobs', 'job', 'travel', 'relocate', 'night', 'day', 'evening', 'rotating',
    'nights', 'days',
  ])
  const keywords = lower
    .replace(/[$\d,/]+/g, ' ')
    .split(/[^a-z]+/)
    .filter((w) => w.length > 2 && !stop.has(w) && !states.includes(w.toUpperCase()))
    .slice(0, 6)

  return { profession, states, minPay, payType, travel, shifts, keywords }
}

export function queryHasFilters(q: CandidateQuery): boolean {
  return !!(q.profession || q.states.length > 0 || q.minPay != null || q.travel || q.shifts.length > 0 || q.keywords.length > 0)
}

// Apply a parsed query to a candidate row (all fields pre-rendered by caller).
export function matchesQuery(
  q: CandidateQuery,
  row: {
    interest?: string | null
    jobTitles?: string | null
    specialty?: string | null
    notes?: string | null
    locationsText?: string
    minPay?: number | null
    payType?: string | null
    travelPreference?: string | null
    shifts?: string[] | null
  },
): boolean {
  if (q.profession) {
    const entry = PROFESSIONS.find((p) => p.canonical === q.profession)
    if (!entry) return false
    if (!professionMatches(entry, row.interest, row.jobTitles, row.specialty, row.notes)) return false
  }
  if (q.states.length > 0) {
    const hay = (row.locationsText ?? '').toUpperCase()
    const ok = q.states.some((s) => hay.includes(`, ${s}`) || hay.includes(`${s}`))
    if (!ok) return false
  }
  if (q.minPay != null) {
    const pay = row.minPay
    if (pay == null || pay < q.minPay) return false
  }
  if (q.travel && row.travelPreference && row.travelPreference !== q.travel && row.travelPreference !== 'relocate') {
    if (q.travel === 'travel') return false
  }
  if (q.shifts.length > 0) {
    const have = row.shifts ?? []
    if (!q.shifts.some((s) => have.includes(s))) return false
  }
  if (q.keywords.length > 0) {
    const hay = [row.interest, row.jobTitles, row.specialty, row.notes, row.locationsText]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    if (!q.keywords.every((k) => hay.includes(k))) return false
  }
  return true
}
