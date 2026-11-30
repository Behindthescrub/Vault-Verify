// Deterministic raw-text candidate parser — zero AI, zero tokens.
// Handles the standard recruiting-blast line format:
//   11/23/2026  Krystal Wright  krystalwrightlpn@icloud.com  (937) 361-3332
//   LPN  REYNOLDSBURG  43068  OH  Open for Travel LPN – Med-Surg/Observation
// Anything it cannot confidently extract stays in `notes` for the recruiter
// to fix in the review card; the optional AI pass (server-side, BYOK) only
// ever fills those gaps. Framework-free (client + server).

import { findProfession } from './professions'

export type ParsedCandidate = {
  name: string | null
  email: string | null
  phone: string | null // display: "(937) 361-3332"
  phoneDigits: string | null // last 10 digits, dedupe key
  dateFound: string | null // raw date token from the text
  profession: string | null // canonical, e.g. "LPN"
  city: string | null
  state: string | null // 2-letter code, e.g. "OH"
  zip: string | null
  interest: string | null // cleaned opportunity phrase (if any)
  notes: string | null // leftover text the parser could not structure
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

export function normalizePhone(raw: string): { display: string; digits: string } | null {
  const digits = raw.replace(/\D/g, '')
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
  if (ten.length !== 10) return null
  return { display: `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`, digits: ten }
}

export function phoneDigitsOf(raw: string | null | undefined): string | null {
  if (!raw) return null
  const d = raw.replace(/\D/g, '')
  const ten = d.length >= 10 ? d.slice(-10) : d
  return ten.length === 10 ? ten : null
}

export const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado',
  CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia',
  HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas',
  KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina',
  ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island',
  SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i
const PHONE_RE = /(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g
const DATE_RE = /\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/

// Words that are never part of a person's name.
const NAME_STOP = new Set([
  'open', 'for', 'travel', 'local', 'contract', 'permanent', 'per', 'diem', 'locums',
  'opportunity', 'position', 'job', 'jobs', 'available', 'available', 'new', 'grad',
  'lpn', 'rn', 'cna', 'med', 'surg', 'observation', 'looking', 'seeking', 'start', 'asap',
  'hospital', 'clinic', 'facility', 'health', 'healthcare', 'nurse', 'pharmacist',
  'therapist', 'technician', 'assistant', 'aide', 'registered', 'licensed', 'certified',
  'full', 'part', 'time', 'night', 'day', 'days', 'nights', 'week', 'weeks', 'monthly',
  'pay', 'rate', 'hourly', 'weekly', 'salary', 'shift', 'shifts', 'immediate', 'urgent',
])

function isTitleWord(w: string): boolean {
  if (w.length < 2) return false
  if (/[A-Z]/.test(w[0]) && /[a-z]/.test(w.slice(1))) return true
  return /^[A-Z]{2,}$/.test(w) // ALLCAPS surname bits
}

function looksLikeNamePair(a: string, b: string): boolean {
  const la = a.toLowerCase()
  const lb = b.toLowerCase()
  if (NAME_STOP.has(la) || NAME_STOP.has(lb)) return false
  if (US_STATES[a.toUpperCase()] && /^[A-Z]{2}$/.test(a)) return false // state code
  if (US_STATES[b.toUpperCase()] && /^[A-Z]{2}$/.test(b)) return false
  // avoid "Krystal LPN" style (profession word as surname)
  if (findProfession(b) && findProfession(b)!.index === 0) return false
  return true
}

export function parseCandidateText(raw: string): ParsedCandidate {
  const text = raw.replace(/\s+/g, ' ').trim()
  let rest = ` ${text} `

  // 1) email
  let email: string | null = null
  const em = rest.match(EMAIL_RE)
  if (em) {
    email = normalizeEmail(em[0])
    rest = rest.replace(em[0], ' ')
  }

  // 2) phone (10-digit US shapes only — dates are 2/2/4 and don't match)
  let phone: string | null = null
  let phoneDigits: string | null = null
  PHONE_RE.lastIndex = 0
  const seen = new Set<string>()
  let pm: RegExpExecArray | null
  while ((pm = PHONE_RE.exec(rest)) !== null) {
    if (seen.has(pm[0])) continue
    seen.add(pm[0])
    const norm = normalizePhone(pm[0])
    if (!norm) continue
    phone = norm.display
    phoneDigits = norm.digits
    rest = rest.replace(pm[0], ' ')
    break
  }

  // 3) date (M/D/YYYY or M-D-YYYY; keep raw text for reference)
  let dateFound: string | null = null
  const dm = rest.match(DATE_RE)
  if (dm) {
    const [, m, d, y] = dm
    const mo = Number(m), da = Number(d)
    const yr = y.length === 2 ? 2000 + Number(y) : Number(y)
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31 && yr >= 2000 && yr <= 2099) {
      dateFound = dm[0]
      rest = rest.replace(dm[0], ' ')
    }
  }

  // 4) zip (5 digits, only after phone/date removal)
  let zip: string | null = null
  const zm = rest.match(/\b\d{5}\b/)
  if (zm) {
    zip = zm[0]
    rest = rest.replace(zm[0], ' ')
  }

  // 5) state (2-letter code as standalone token, or full name)
  let state: string | null = null
  let stateIndex = -1
  const sm = rest.match(/\b([A-Z]{2})\b/)
  if (sm && US_STATES[sm[1]]) {
    state = sm[1]
    stateIndex = sm.index ?? -1
    rest = rest.replace(sm[0], ' ')
  } else {
    for (const [code, full] of Object.entries(US_STATES)) {
      const re = new RegExp(`\\b${full}\\b`, 'i')
      const fm = rest.match(re)
      if (fm) {
        state = code
        stateIndex = fm.index ?? -1
        rest = rest.replace(fm[0], ' ')
        break
      }
    }
  }

  // 6) city — 1–3 capitalized words right before where the state was
  let city: string | null = null
  if (stateIndex >= 0) {
    const before = rest.slice(0, stateIndex).trim()
    const words = before.split(/\s+/).filter(Boolean)
    const cityWords: string[] = []
    for (let i = words.length - 1; i >= 0 && cityWords.length < 3; i--) {
      const w = words[i].replace(/[,;:]$/, '')
      if (!w) break
      if (isTitleWord(w) && !NAME_STOP.has(w.toLowerCase())) {
        cityWords.unshift(w)
      } else break
    }
    if (cityWords.length > 0) {
      city = cityWords.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ')
      for (const w of cityWords) {
        const i = rest.indexOf(w)
        if (i !== -1) rest = rest.slice(0, i) + rest.slice(i + w.length)
      }
    }
  }

  // 7) profession (canonical)
  let profession: string | null = null
  const pf = findProfession(rest)
  if (pf) {
    profession = pf.entry.canonical
    const used = rest.slice(pf.index, pf.index + 24).match(new RegExp(pf.entry.aliases.find((a) => rest.toLowerCase().includes(a)) ?? pf.entry.canonical, 'i'))
    const alias = used?.[0] ?? pf.entry.canonical
    const ai = rest.toLowerCase().indexOf(alias.toLowerCase())
    if (ai !== -1) rest = rest.slice(0, ai) + rest.slice(ai + alias.length)
  }

  // 8) name — best TitleCase pair in what remains
  let name: string | null = null
  const tokens = rest.split(/\s+/).map((t) => t.replace(/[(),;:.]+$/, '')).filter(Boolean)
  let bestScore = -1
  let bestIdx = -1
  for (let i = 0; i + 1 < tokens.length; i++) {
    const a = tokens[i], b = tokens[i + 1]
    if (!isTitleWord(a) || !isTitleWord(b)) continue
    if (!looksLikeNamePair(a, b)) continue
    let score = 1
    // names usually sit near the contact tokens — reward adjacency
    const joined = `${a} ${b}`.toLowerCase()
    if (email && email.startsWith(a.toLowerCase())) score += 3
    if (email && email.includes(b.toLowerCase())) score += 3
    if (score > bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  if (bestIdx !== -1) {
    name = `${tokens[bestIdx]} ${tokens[bestIdx + 1]}`
    // remove them from the leftover
    const a = tokens[bestIdx], b = tokens[bestIdx + 1]
    const combined = new RegExp(`${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
    rest = rest.replace(combined, ' ')
  }

  // 9) leftover → interest / notes
  let leftover = rest.replace(/\s+/g, ' ').replace(/^[\s,;:.\-–—]+|[\s,;:.\-–—]+$/g, '').trim()
  leftover = leftover.replace(/\b(med|surg)\b/gi, (m) => m.toUpperCase()) // Med-Surg casing nicety
  let interest: string | null = null
  const INT_RE = /(open (?:for|to)|looking for|interested in|seeking|available for)/i
  const im = leftover.match(INT_RE)
  if (im && leftover.length > im[0].length + 3) {
    interest = leftover.slice(im.index).slice(0, 160).trim()
    leftover = leftover.slice(0, im.index).trim()
  }
  if (leftover.length < 3) leftover = ''
  if (interest && interest.length < 3) interest = null

  return {
    name,
    email,
    phone,
    phoneDigits,
    dateFound,
    profession,
    city,
    state,
    zip,
    interest,
    notes: leftover || null,
  }
}
