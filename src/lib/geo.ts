// IP → location, fully deterministic (no AI, no API keys, zero tokens).
// Used to answer "where was the link opened from?" — India vs US etc.
//
// Privacy by design: the raw IP is used transiently to derive
// country/region/city and is NEVER stored, logged, or echoed back.
//
// Resolution order:
//   1. Free geolocation API (ip-api.com, then ipwho.is) — full names,
//      no key, results cached in-memory per warm instance (30 min).
//   2. Vercel geo headers (x-vercel-ip-country…) — instant fallback when
//      the lookup fails or is rate-limited (45/min free tier).
//   3. null → stored as "Unknown" — never blocks or breaks the form.

export type GeoLocation = {
  country: string
  countryCode: string
  region: string
  city: string
}

type CacheEntry = { at: number; loc: GeoLocation | null }

const CACHE = new Map<string, CacheEntry>()
const CACHE_TTL_MS = 30 * 60 * 1000
const CACHE_MAX = 1000

// Display names for the Vercel-header fallback (which only gives the code).
// Covers the countries a US healthcare staffing audience realistically
// comes from; anything else falls back to showing the code itself.
const COUNTRY_NAMES: Record<string, string> = {
  US: 'United States', IN: 'India', CA: 'Canada', GB: 'United Kingdom',
  PH: 'Philippines', NG: 'Nigeria', AE: 'United Arab Emirates', SA: 'Saudi Arabia',
  PK: 'Pakistan', BD: 'Bangladesh', LK: 'Sri Lanka', NP: 'Nepal',
  MY: 'Malaysia', AU: 'Australia', NZ: 'New Zealand', DE: 'Germany',
  IE: 'Ireland', ZA: 'South Africa', KE: 'Kenya', GH: 'Ghana',
  JM: 'Jamaica', HT: 'Haiti', MX: 'Mexico', BR: 'Brazil', CO: 'Colombia',
}

/** True for loopback / LAN / link-local / multicast ranges — never geolocate. */
export function isPrivateIp(ip: string): boolean {
  if (ip.includes(':')) {
    const v6 = ip.toLowerCase()
    return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') ||
      v6.startsWith('fe80') || v6.startsWith('::ffff:127.')
  }
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!m) return true
  const [a, b] = [Number(m[1]), Number(m[2])]
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

/** Client IP from proxy headers (Vercel sets x-forwarded-for on every req). */
export function clientIp(headers: Headers): string | null {
  const xf = headers.get('x-forwarded-for') ?? ''
  for (const part of xf.split(',')) {
    const ip = part.trim()
    if (ip && !isPrivateIp(ip)) return ip
  }
  const real = headers.get('x-real-ip')
  if (real && !isPrivateIp(real)) return real.trim()
  return null
}

async function fetchJson(url: string, timeoutMs: number): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), cache: 'no-store' })
    if (!res.ok) return null
    const body: unknown = await res.json()
    return body && typeof body === 'object' ? (body as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

async function lookupIp(ip: string): Promise<GeoLocation | null> {
  const hit = CACHE.get(ip)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.loc

  let loc: GeoLocation | null = null
  // 1) ip-api.com free tier — plain HTTP, no key, full names
  const a = await fetchJson(
    `http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,country,countryCode,regionName,city`,
    2000,
  )
  if (a && a.status === 'success') {
    loc = { country: str(a.country), countryCode: str(a.countryCode), region: str(a.regionName), city: str(a.city) }
  }
  // 2) ipwho.is free tier — HTTPS, no key
  if (!loc) {
    const b = await fetchJson(`https://ipwho.is/${encodeURIComponent(ip)}`, 2000)
    if (b && b.success === true) {
      loc = { country: str(b.country), countryCode: str(b.country_code), region: str(b.region), city: str(b.city) }
    }
  }

  if (CACHE.size >= CACHE_MAX) CACHE.clear()
  CACHE.set(ip, { at: Date.now(), loc })
  return loc
}

/** Vercel geo headers — instant, but code-only for the country. */
function geoFromVercelHeaders(headers: Headers): GeoLocation | null {
  const cc = (headers.get('x-vercel-ip-country') ?? '').trim().toUpperCase()
  if (cc.length !== 2) return null
  let city = ''
  try {
    city = decodeURIComponent(headers.get('x-vercel-ip-city') ?? '')
  } catch {
    city = ''
  }
  return {
    country: COUNTRY_NAMES[cc] ?? cc,
    countryCode: cc,
    region: headers.get('x-vercel-ip-country-region') ?? '',
    city,
  }
}

/**
 * Derive the location for the current request. Never throws, never stores
 * the IP — the caller persists only the returned country/region/city.
 */
export async function locateRequest(headers: Headers): Promise<GeoLocation | null> {
  try {
    const ip = clientIp(headers)
    if (ip) {
      const loc = await lookupIp(ip)
      if (loc && (loc.country || loc.countryCode || loc.city)) return loc
    }
  } catch {
    /* fall through to headers */
  }
  return geoFromVercelHeaders(headers)
}
