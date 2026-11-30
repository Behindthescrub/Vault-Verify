// Deterministic natural-language date/time parser for follow-ups — zero AI.
// Understands recruiter shorthand:
//   "in 2 days", "tomorrow", "tomorrow 10am", "today 4pm", "next monday",
//   "friday", "friday 9:30am", "next week", "12/5", "12/5 3pm", "dec 5"
// Everything is resolved on Eastern Time (the platform clock); an unparsed
// string returns null and the UI falls back to a datetime picker.

import { etParts, etWallTimeToUtc } from './est-time'

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

function parseTime(s: string): { hh: number; mm: number } | null {
  const m = s.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) ?? s.match(/\b(\d{1,2}):(\d{2})\b/)
  if (!m) return null
  let hh = Number(m[1])
  const mm = m[2] ? Number(m[2]) : 0
  const mer = m[3]?.toLowerCase()
  if (mer === 'pm' && hh < 12) hh += 12
  if (mer === 'am' && hh === 12) hh = 0
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null
  return { hh, mm }
}

export type ParsedFollowUpDate =
  | { ok: true; date: Date; matched: string }
  | { ok: false }

// Parse recruiter shorthand into an absolute UTC Date, ET-resolved.
export function parseFollowUpWhen(input: string, now = new Date()): ParsedFollowUpDate {
  const s = input.trim().toLowerCase()
  if (!s) return { ok: false }
  const et = etParts(now)

  const time = parseTime(s) ?? { hh: 9, mm: 0 } // default 9:00 AM ET
  const mk = (y: number, m: number, day: number, hh = time.hh, mm = time.mm) =>
    etWallTimeToUtc({ y, m, day, hh, mm })

  const hasAmPm = /\b(am|pm)\b/i.test(s) || /\d{1,2}:\d{2}/.test(s)

  // "in N days" / "in N day" / "in 2 weeks"
  let m = s.match(/\bin\s+(\d{1,2})\s*(day|days|week|weeks)\b/)
  if (m) {
    const n = Number(m[1])
    const mult = m[2].startsWith('week') ? 7 : 1
    const target = new Date(now.getTime() + n * mult * 86_400_000)
    const t = etParts(target)
    return { ok: true, date: mk(t.y, t.m, t.day, hasAmPm ? time.hh : 9, hasAmPm ? time.mm : 0), matched: m[0] }
  }

  // "today"
  if (/\btoday\b/.test(s)) return { ok: true, date: mk(et.y, et.m, et.day), matched: 'today' }

  // "tomorrow"
  if (/\btomorrow\b/.test(s)) {
    const t = etParts(new Date(now.getTime() + 86_400_000))
    return { ok: true, date: mk(t.y, t.m, t.day, hasAmPm ? time.hh : 9, hasAmPm ? time.mm : 0), matched: 'tomorrow' }
  }

  // "next week"
  if (/\bnext week\b/.test(s)) {
    const t = etParts(new Date(now.getTime() + 7 * 86_400_000))
    return { ok: true, date: mk(t.y, t.m, t.day, hasAmPm ? time.hh : 9, hasAmPm ? time.mm : 0), matched: 'next week' }
  }

  // "next monday" / "monday" / "friday 9am"
  m = s.match(/\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/)
  if (m) {
    const want = WEEKDAYS.indexOf(m[2])
    // current ET weekday, computed numerically
    const wdFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short' })
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(wdFmt.format(now))
    let add = (want - wd + 7) % 7
    if (add === 0) add = 7 // "monday" on a monday = next monday
    if (m[1]) {
      // "next monday" — if the coming one is within this week, push one more
      if (add < 7 - wd) add += 7
    }
    const t = etParts(new Date(now.getTime() + add * 86_400_000))
    return { ok: true, date: mk(t.y, t.m, t.day, hasAmPm ? time.hh : 9, hasAmPm ? time.mm : 0), matched: m[0] }
  }

  // "12/5", "12/5/2026" (+ optional time)
  m = s.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/)
  if (m) {
    const mo = Number(m[1])
    const day = Number(m[2])
    const yr = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : et.y
    if (mo >= 1 && mo <= 12 && day >= 1 && day <= 31) {
      return { ok: true, date: mk(yr, mo, day, hasAmPm ? time.hh : 9, hasAmPm ? time.mm : 0), matched: m[0] }
    }
  }

  // "dec 5", "december 5th" (+ optional time)
  m = s.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/)
  if (m) {
    const mo = MONTHS.findIndex((x) => x.startsWith(m![1])) + 1
    const day = Number(m[2])
    let yr = et.y
    // if the date already passed this year, assume next year
    if (mo < et.m || (mo === et.m && day < et.day)) yr += 1
    return { ok: true, date: mk(yr, mo, day, hasAmPm ? time.hh : 9, hasAmPm ? time.mm : 0), matched: m[0] }
  }

  // bare time "10am", "3:30pm" → today (or tomorrow if already past)
  const tOnly = s.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/)
  if (tOnly) {
    const hh = Number(tOnly[1]) + (tOnly[3] === 'pm' && Number(tOnly[1]) < 12 ? 12 : 0)
    const mm = tOnly[2] ? Number(tOnly[2]) : 0
    const d = mk(et.y, et.m, et.day, hh === 12 && tOnly[3] === 'am' ? 0 : hh, mm)
    if (d.getTime() > now.getTime()) return { ok: true, date: d, matched: s }
    const t = etParts(new Date(now.getTime() + 86_400_000))
    return { ok: true, date: mk(t.y, t.m, t.day, hh === 12 && tOnly[3] === 'am' ? 0 : hh, mm), matched: `${s} (tomorrow)` }
  }

  return { ok: false }
}
