// Eastern Time (ET) helpers — the platform clock. Recruiting in healthcare
// runs on ET, so heat buckets (hot/warm/cold), "today's follow-ups" and all
// date labels are computed on America/New_York day boundaries.
// Framework-free: safe on client and server.

export const ET_TZ = 'America/New_York'

export type EtParts = {
  y: number
  m: number // 1-12
  day: number
  hh: number // 0-23
  mm: number
  ss: number
}

const etFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: ET_TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

export function etParts(d: Date): EtParts {
  const p = etFmt.formatToParts(d)
  const get = (t: string) => Number(p.find((x) => x.type === t)?.value ?? 0)
  return { y: get('year'), m: get('month'), day: get('day'), hh: get('hour'), mm: get('minute'), ss: get('second') }
}

// "2026-11-23" (ET calendar date of d)
export function etDayKey(d: Date): string {
  const { y, m, day } = etParts(d)
  return `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// Start of an ET calendar day ("2026-11-23T00:00 ET") as a UTC Date.
export function etDayStart(d: Date): Date {
  const { y, m, day } = etParts(d)
  return etDayKeyToUtc(`${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`)
}

// Start of the ET day given by key "YYYY-MM-DD" as a UTC Date.
export function etDayKeyToUtc(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  // Try both standard offsets (-5/-4); the one that renders back as midnight ET wins.
  for (const off of [5, 4]) {
    const t = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) + off * 3_600_000)
    const p = etParts(t)
    if (p.y === y && p.m === m && p.day === d && p.hh === 0) return t
  }
  return new Date(Date.UTC(y, m - 1, d, 5, 0, 0))
}

// Whole ET days from → to (to - from), e.g. contacted 3 ET-days ago → 3.
export function daysBetweenEt(from: Date, to: Date): number {
  return Math.round((etDayStart(to).getTime() - etDayStart(from).getTime()) / 86_400_000)
}

export function etTodayRange(now = new Date()): { start: Date; end: Date } {
  const start = etDayStart(now)
  return { start, end: new Date(start.getTime() + 86_400_000) }
}

// ET wall time → UTC Date. wall = {y, m, day, hh, mm}.
export function etWallTimeToUtc(wall: { y: number; m: number; day: number; hh?: number; mm?: number }): Date {
  const { hh = 0, mm = 0 } = wall
  for (const off of [5, 4]) {
    const t = new Date(Date.UTC(wall.y, wall.m - 1, wall.day, hh, mm, 0) + off * 3_600_000)
    const p = etParts(t)
    if (p.y === wall.y && p.m === wall.m && p.day === wall.day && p.hh === hh && p.mm === mm) return t
  }
  return new Date(Date.UTC(wall.y, wall.m - 1, wall.day, hh, mm, 0) - 4 * 3_600_000)
}

const dateFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ET_TZ,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

const dateTimeFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ET_TZ,
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

const clockFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ET_TZ,
  hour: 'numeric',
  minute: '2-digit',
})

export function fmtEtDate(d: Date | string): string {
  return dateFmt.format(new Date(d))
}

export function fmtEtDateTime(d: Date | string): string {
  return `${dateTimeFmt.format(new Date(d))} ET`
}

export function fmtEtClock(d: Date | string): string {
  return `${clockFmt.format(new Date(d))} ET`
}

// "3d ago" style, ET-day based. Returns null for future/null.
export function relDaysEt(d: Date | string | null | undefined, now = new Date()): string | null {
  if (!d) return null
  const days = daysBetweenEt(new Date(d), now)
  if (days < 0) return fmtEtDate(d) // future — show the date
  if (days === 0) return 'today'
  if (days === 1) return 'yesterday'
  return `${days}d ago`
}
