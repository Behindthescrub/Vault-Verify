'use client'

// Candidate-facing quick form — the "we don't believe in cold calling"
// channel. The recruiter shares ONE link with many candidates; each
// candidate fills this form separately.
//
// Conversion first: the only required part is one short block (name + phone
// or email). The quick part then asks the four things a recruiter actually
// needs to match — role (job title + specialties, add as many as they have),
// where they'd work (city + US state + how far they'd travel + open to
// anywhere with better pay), pay expectation (per hour or per week · range /
// starting at / up to / exact) and the best way to connect (text / call /
// email / other). Everything else — employment type, shifts, the real
// rotating schedule, more locations, notes — lives behind an optional
// "advanced details" toggle. Draft auto-saves to localStorage. Availability
// is captured as a repeating 1–4 week cycle, the way healthcare schedules
// actually work ("Week A nights M/T/F, Week B days T/S/S, repeats every
// 2 weeks").

import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NumberInput } from '@/components/number-input'
import { api } from '@/lib/client-api'
import {
  EMPLOYMENT_TYPE_OPTIONS, SHIFT_OPTIONS, WORK_SETTING_OPTIONS, WORK_BASIS_LABELS,
  PAY_MODE_LABELS, PAY_UNIT_OPTIONS, BEST_CONTACT_LABELS, US_STATES,
  DAY_LABELS, type Availability, type DayStatus, type LocationPref, type ProspectData,
} from '@/lib/prospect'
import {
  CalendarCheck2, Check, CheckCircle2, ChevronDown, FileUp, Loader2,
  MapPin, PartyPopper, Plus, Send, Sparkles, UserRound, X, Zap,
} from 'lucide-react'

type PublicInfo = {
  mode: 'link' | 'prospect' // shared link vs legacy per-candidate link
  company: string
  interest: string | null
  alreadySubmitted: boolean
}

const BLANK_FORM: ProspectData = {
  firstName: '', lastName: '', phone: '', email: '',
  jobTitles: '', specialties: [''],
  employmentTypes: [], workBasis: 'any', shifts: [], settingsWorkedIn: [],
  payType: 'hourly', payMode: 'range', minPay: undefined, desiredPay: undefined,
  openToTravelAnywhere: undefined,
  locations: [{ city: '', state: '', radiusMiles: undefined }],
  bestContactMethod: undefined, bestContactOther: '',
  availability: { mode: 'cycle', cycleWeeks: 2, weeks: weekInit(2) },
  notes: '',
}

const EMPTY_LOC: LocationPref = { city: '', state: '', radiusMiles: undefined }

function weekInit(n: number): Availability['weeks'] {
  return Array.from({ length: n }, () => ({ shift: 'day' as const, window: '', days: Array(7).fill('available') as DayStatus[] }))
}

function weekWorking(w: { shift: string; days: DayStatus[] }): DayStatus[] {
  return w.days.map((d) => (d === 'work_day' || d === 'work_night' ? (w.shift === 'night' ? 'work_night' : 'work_day') : d))
}

export function ProspectFill({ token }: { token: string }) {
  const [info, setInfo] = useState<PublicInfo | null>(null)
  const [error, setError] = useState('')
  const [advanced, setAdvanced] = useState(false) // optional detail, collapsed by default
  const [attempted, setAttempted] = useState(false)
  const [f, setF] = useState<ProspectData>(BLANK_FORM)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [done, setDone] = useState(false)
  const [resumeToken, setResumeToken] = useState<string | null>(null) // per-submission upload capability
  const [resumeState, setResumeState] = useState<{ status: 'idle' | 'busy' | 'done' | 'error'; message?: string }>({ status: 'idle' })
  const restored = useRef(false)

  useEffect(() => {
    api<{ prospect: PublicInfo }>(`/api/public/prospect/${token}`)
      .then((d) => setInfo({ mode: 'link', interest: null, alreadySubmitted: false, ...d.prospect }))
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load'))
    try {
      const saved = localStorage.getItem(`prospect-draft-${token}`)
      if (saved) {
        const parsed = JSON.parse(saved) as ProspectData
        setF((prev) => ({ ...prev, ...parsed }))
      }
    } catch { /* ignore corrupt drafts */ }
    restored.current = true
  }, [token])

  // autosave draft (after restore)
  useEffect(() => {
    if (!restored.current || done) return
    try { localStorage.setItem(`prospect-draft-${token}`, JSON.stringify(f)) } catch { /* storage full/blocked */ }
  }, [f, token, done])

  const set = <K extends keyof ProspectData>(key: K, value: ProspectData[K]) =>
    setF((s) => ({ ...s, [key]: value }))

  const availability = f.availability ?? { mode: 'cycle' as const }
  const setAvailability = (patch: Partial<Availability>) =>
    setF((s) => ({ ...s, availability: { ...(s.availability ?? { mode: 'cycle' }), ...patch } }))

  function setCycleWeeks(n: 1 | 2 | 3 | 4) {
    const cur = availability.weeks ?? []
    const weeks = Array.from({ length: n }, (_, i) => cur[i] ?? { shift: 'day' as const, window: '', days: Array(7).fill('available') as DayStatus[] })
    setAvailability({ cycleWeeks: n, weeks })
  }

  function setWeek(idx: number, patch: Partial<NonNullable<Availability['weeks']>[number]>) {
    const weeks = (availability.weeks ?? []).map((w, i) => (i === idx ? { ...w, ...patch, days: weekWorking(w) } : w))
    setAvailability({ weeks })
  }

  function cycleDay(weekIdx: number, dayIdx: number) {
    const weeks = (availability.weeks ?? []).map((w, i) => {
      if (i !== weekIdx) return w
      const days = [...w.days]
      const cur = days[dayIdx]
      // available → working → off → available
      if (cur === 'available' || cur === undefined) days[dayIdx] = w.shift === 'night' ? 'work_night' : 'work_day'
      else if (cur === 'work_day' || cur === 'work_night') days[dayIdx] = 'off'
      else days[dayIdx] = 'available'
      return { ...w, days }
    })
    setAvailability({ weeks })
  }

  function setLoc(i: number, patch: Partial<LocationPref>) {
    setF((s) => {
      // The primary location row (index 0) always exists in the quick part.
      const base = s.locations && s.locations.length > 0 ? [...s.locations] : [EMPTY_LOC]
      while (base.length <= i) base.push(EMPTY_LOC)
      return { ...s, locations: base.map((l, j) => (j === i ? { ...l, ...patch } : l)) }
    })
  }

  // Specialty rows — "+" adds another, × removes (always at least one).
  const specialties = f.specialties?.length ? f.specialties : ['']
  function setSpecialty(i: number, v: string) {
    set('specialties', specialties.map((s, j) => (j === i ? v : s)))
  }
  function addSpecialty() {
    set('specialties', [...specialties, ''])
  }
  function removeSpecialty(i: number) {
    if (specialties.length <= 1) return
    set('specialties', specialties.filter((_, j) => j !== i))
  }

  // Primary location = the quick part's city/state/travel row.
  const loc = f.locations?.[0] ?? EMPTY_LOC
  // Additional areas (advanced) = every row after the primary.
  const extraLocations = f.locations?.slice(1) ?? []
  const payMode = f.payMode ?? 'range'
  const payUnitShort = f.payType === 'weekly' ? 'wk' : 'hr'

  // The quick form: who you are, how to reach you, what role you want.
  const quickValid = useMemo(
    () => f.firstName.trim() !== '' && f.lastName.trim() !== '' && (f.phone?.trim() !== '' || f.email?.trim() !== ''),
    [f],
  )

  async function submit() {
    if (!quickValid || !consent) {
      setAttempted(true)
      return
    }
    setBusy(true)
    setSubmitError('')
    try {
      // Only store availability when the candidate actually said something:
      // a working/off day, not-released mode, extra-shifts or schedule notes.
      // An untouched default grid is noise, not information.
      const weeks = availability.weeks ?? []
      const hasWorkPattern = weeks.some((w) => w.days.some((d) => d === 'work_day' || d === 'work_night' || d === 'off'))
      const availabilityMeaningful =
        availability.mode === 'unknown' ||
        hasWorkPattern ||
        availability.openToExtraShifts === true ||
        !!(availability.timeOffNotes ?? '').trim()
      // Pay numbers are normalized to the mode the candidate picked:
      // starting_at → only min, up_to → only max, exact → both equal.
      const specList = specialties.map((s) => s.trim()).filter(Boolean)
      const hasPay = (f.minPay ?? 0) > 0 || (f.desiredPay ?? 0) > 0
      const payFrom = payMode === 'up_to' ? undefined : f.minPay || undefined
      const payTo = payMode === 'starting_at' ? undefined : f.desiredPay || undefined
      const payExact = payMode === 'exact' ? (f.minPay || f.desiredPay || undefined) : undefined
      const payload: ProspectData = {
        ...f,
        phone: f.phone?.trim() || undefined,
        email: f.email?.trim() || undefined,
        jobTitles: f.jobTitles?.trim() || undefined,
        specialty: undefined, // legacy single field — new rows use specialties
        specialties: specList.length > 0 ? specList : undefined,
        payType: hasPay ? (f.payType === 'weekly' ? 'weekly' : 'hourly') : undefined,
        payMode: hasPay ? payMode : undefined,
        minPay: payExact ?? payFrom,
        desiredPay: payExact ?? payTo,
        payFrequency: undefined, // no longer asked — keep old records untouched
        payNegotiable: f.payNegotiable || undefined,
        travelPreference: undefined, // replaced by travel miles + open-to-anywhere
        openToTravelAnywhere: f.openToTravelAnywhere || undefined,
        bestContactMethod: f.bestContactMethod || undefined,
        bestContactOther: f.bestContactMethod === 'other' ? (f.bestContactOther?.trim() || undefined) : undefined,
        locations: (f.locations ?? []).filter((l) => l.city.trim() !== '' || l.state.trim() !== ''),
        availability: advanced && availabilityMeaningful
          ? {
              ...availability,
              weeks: weeks.map((w) => ({ ...w, window: w.window?.trim() || undefined, days: weekWorking(w) })),
            }
          : undefined, // untouched advanced section → nothing noisey stored
        notes: f.notes?.trim() || undefined,
        consent: true,
      }
      const res = await api<{ token?: string }>(`/api/public/prospect/${token}/submit`, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      if (res.token) setResumeToken(res.token)
      try { localStorage.removeItem(`prospect-draft-${token}`) } catch { /* ignore */ }
      setDone(true)
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
      setSubmitError(e instanceof Error ? e.message : 'Submit failed')
    } finally {
      setBusy(false)
    }
  }

  async function uploadResume(file: File | null) {
    if (!file) return
    setResumeState({ status: 'busy' })
    try {
      const fd = new FormData()
      fd.append('resume', file)
      const res = await fetch(`/api/public/prospect/${resumeToken ?? token}/resume`, { method: 'POST', body: fd })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Upload failed')
      setResumeState({ status: 'done', message: file.name })
    } catch (e) {
      setResumeState({ status: 'error', message: e instanceof Error ? e.message : 'Upload failed' })
    }
  }

  if (error) {
    return (
      <Shell>
        <div className="text-center py-14 px-6">
          <UserRound className="w-10 h-10 mx-auto text-[#CBE8D6] mb-3" />
          <div className="font-bold text-[15px] text-[#334155]">Link unavailable</div>
          <p className="text-[13px] text-[#94a3b8] mt-1.5 max-w-sm mx-auto">{error}</p>
        </div>
      </Shell>
    )
  }
  if (!info) {
    return <div className="min-h-screen flex items-center justify-center text-[#94a3b8]"><Loader2 className="w-6 h-6 animate-spin" /></div>
  }

  if (done) {
    return (
      <Shell>
        <div className="px-6 sm:px-10 py-12 text-center">
          <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center text-white"
            style={{ background: 'linear-gradient(135deg,#34A853,#2E9E5B)', boxShadow: '0 4px 14px rgba(5,150,105,0.30)' }}>
            <PartyPopper className="w-7 h-7" />
          </div>
          <h1 className="text-[24px] font-extrabold tracking-tight text-[#0f172a] mt-4">Thank you, {f.firstName}!</h1>
          <p className="text-[14px] text-[#64748b] mt-2 max-w-md mx-auto leading-relaxed">
            Your career profile is with {info.company}. We&apos;ll only reach out when an opportunity actually
            matches what you told us — no cold calls, ever.
          </p>

          <div className="mt-7 max-w-md mx-auto rounded-2xl border border-[#eaeef5] bg-[#f8fafc] px-5 py-4 text-left">
            <div className="text-[11px] font-extrabold uppercase tracking-[0.7px] text-[#334155] flex items-center gap-1.5">
              <FileUp className="w-3.5 h-3.5" /> Attach your resume <span className="text-[#94a3b8] font-semibold">(optional)</span>
            </div>
            {resumeState.status === 'done' ? (
              <div className="mt-3 flex items-center gap-2 bg-[#E9F5EC] border border-[#a7f3d0] text-[#2E9E5B] rounded-xl px-3.5 py-2.5 text-[13px] font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> {resumeState.message} attached
              </div>
            ) : (
              <div className="mt-3">
                <input
                  id="resume-input" type="file" accept=".pdf,.doc,.docx" className="hidden"
                  onChange={(e) => uploadResume(e.target.files?.[0] ?? null)}
                />
                <Button
                  variant="outline" disabled={resumeState.status === 'busy'}
                  onClick={() => document.getElementById('resume-input')?.click()}
                  className="w-full h-11 border-dashed border-[#9DDBB6] bg-white text-[#1E6B3C] font-bold gap-2">
                  {resumeState.status === 'busy' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
                  {resumeState.status === 'busy' ? 'Uploading…' : 'Choose PDF or DOC file (max 4 MB)'}
                </Button>
                {resumeState.status === 'error' && (
                  <p className="text-[12px] font-semibold text-[#E5484D] mt-2">{resumeState.message}</p>
                )}
              </div>
            )}
          </div>

          <p className="text-[12px] text-[#94a3b8] mt-6">
            You can close this page now — your preferences are saved with {info.company}.
          </p>
        </div>
      </Shell>
    )
  }

  if (info.alreadySubmitted) {
    return (
      <Shell>
        <div className="text-center py-14 px-6">
          <CheckCircle2 className="w-10 h-10 mx-auto text-[#2E9E5B] mb-3" />
          <div className="font-bold text-[15px] text-[#334155]">Profile already submitted</div>
          <p className="text-[13px] text-[#94a3b8] mt-1.5 max-w-sm mx-auto">
            Your career preferences are already with {info.company}. They&apos;ll reach out when something matches.
          </p>
        </div>
      </Shell>
    )
  }

  return (
    <Shell>
      {/* Pitch header */}
      <div className="px-6 sm:px-10 py-7 text-white"
        style={{ background: 'radial-gradient(600px 200px at 0% 0%, rgba(46,158,91,0.35), transparent 60%), linear-gradient(135deg,#0A2B23 0%, #0E3B32 60%, #124F41 100%)' }}>
        <div className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.8px] text-[#A8CFB8]">
          <UserRound className="w-3.5 h-3.5" /> Career profile · {info.company}
        </div>
        <h1 className="text-[22px] sm:text-[26px] font-extrabold tracking-tight mt-2">
          We don&apos;t believe in cold calling.
        </h1>
        <p className="text-[13.5px] text-[#A8CFB8] mt-1.5 leading-relaxed max-w-[560px]">
          {`Tell us what the right opportunity looks like for you, and ${info.company} will only reach out when they actually have it. Takes about 2 minutes — no account needed.`}
        </p>
        <div className="flex items-center gap-2 mt-3 flex-wrap">
          <span className="inline-flex items-center gap-1.5 bg-white/10 border border-white/15 rounded-full px-3 py-1.5 text-[12px] font-semibold">
            <Zap className="w-3.5 h-3.5" /> Only 3 required fields
          </span>
          {info.interest && (
            <span className="inline-flex items-center gap-1.5 bg-white/10 border border-white/15 rounded-full px-3 py-1.5 text-[12px] font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5" /> Reaching out about: {info.interest}
            </span>
          )}
        </div>
      </div>

      {/* ─── Quick form (the required part) ─── */}
      <div className="px-6 sm:px-10 pt-6">
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <h2 className="text-[17px] font-extrabold tracking-tight text-[#0f172a]">The quick part</h2>
          <span className="text-[11.5px] font-bold text-[#1E6B3C] bg-[#E9F5EC] border border-[#CBE8D6] rounded-full px-2.5 py-1">required · ~2 minutes</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mt-4">
          <Field label="First name *"><Input value={f.firstName} onChange={(e) => set('firstName', e.target.value)} placeholder="Jordan" className="h-11" /></Field>
          <Field label="Last name *"><Input value={f.lastName} onChange={(e) => set('lastName', e.target.value)} placeholder="Miles" className="h-11" /></Field>
          <Field label="Phone *">
            <Input value={f.phone ?? ''} onChange={(e) => set('phone', e.target.value)} placeholder="(555) 555-5555" className="h-11" />
          </Field>
          <Field label="Email *">
            <Input type="email" value={f.email ?? ''} onChange={(e) => set('email', e.target.value)} placeholder="jordan@email.com" className="h-11" />
          </Field>
        </div>
        <p className="text-[11.5px] text-[#94a3b8] mt-2.5">* Phone or email — either one is fine, we just need one way to reach you. Everything below is optional, but it helps us match you faster.</p>

        {/* 1 — Role: job title + specialties (add as many as they have) */}
        <div className="mt-6 pt-5 border-t border-dashed border-[#e2e8f0] space-y-4">
          <QuickHead n={1} title="What role are you looking for?" sub="The job title you want — plus your specialty if you have one (or more)." />
          <Field label="Job title">
            <Input value={f.jobTitles ?? ''} onChange={(e) => set('jobTitles', e.target.value)} placeholder="RN, LPN, CT Tech, Surg Tech…" className="h-11" maxLength={200} />
          </Field>
          <div>
            <span className="block text-[10.5px] font-bold tracking-[0.6px] uppercase text-[#334155] mb-1.5">Specialty — add as many as you have</span>
            <div className="space-y-2">
              {specialties.map((s, i) => (
                <div key={i} className="flex gap-2">
                  <Input value={s} onChange={(e) => setSpecialty(i, e.target.value)} placeholder="ICU, Med-Surg, Endoscopy…" className="h-11" maxLength={60} />
                  {specialties.length > 1 && (
                    <button type="button" onClick={() => removeSpecialty(i)} aria-label="Remove specialty"
                      className="w-11 h-11 shrink-0 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] text-[#94a3b8] hover:text-[#E5484D] hover:border-[#f3b8ba] hover:bg-[#FDEEEE] inline-flex items-center justify-center cursor-pointer transition-colors">
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <Button variant="outline" onClick={addSpecialty} className="h-10 mt-2 border-dashed border-[#9DDBB6] text-[#1E6B3C] font-bold gap-1.5">
              <Plus className="w-4 h-4" /> Add another specialty
            </Button>
          </div>
        </div>

        {/* 2 — Location: city + state (US only) + travel miles + open to anywhere */}
        <div className="mt-6 pt-5 border-t border-dashed border-[#e2e8f0] space-y-4">
          <QuickHead n={2} title="Where are you looking to work?" sub="Your city and state — and how far you'd actually go." />
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <Field label="City">
              <Input value={loc.city} onChange={(e) => setLoc(0, { city: e.target.value })} placeholder="Atlanta" className="h-11" maxLength={80} />
            </Field>
            <Field label="State (US)">
              <SelectLike value={loc.state} onChange={(v) => setLoc(0, { state: v })} options={[['', 'Select a state…'], ...US_STATES]} />
            </Field>
            <Field label="Willing to travel (miles)">
              <NumberInput value={loc.radiusMiles ?? 0} onChange={(v) => setLoc(0, { radiusMiles: v || undefined })} step={5} placeholder="e.g. 50" className="h-11" />
            </Field>
          </div>
          <CheckToggle checked={!!f.openToTravelAnywhere} onClick={() => set('openToTravelAnywhere', !f.openToTravelAnywhere)}>
            I&apos;m open to traveling anywhere if the pay is better
          </CheckToggle>
        </div>

        {/* 3 — Pay expectation: hourly or weekly · range / starting at / up to / exact */}
        <div className="mt-6 pt-5 border-t border-dashed border-[#e2e8f0] space-y-4">
          <QuickHead n={3} title="What pay are you expecting?" sub="Rough numbers are fine — this is just so nobody wastes your time." />
          <RadioRow label="Per hour or per week?" options={PAY_UNIT_OPTIONS} value={f.payType === 'weekly' ? 'weekly' : 'hourly'}
            onChange={(v) => set('payType', v as ProspectData['payType'])} />
          <RadioRow label="How do you think about it?" options={Object.entries(PAY_MODE_LABELS)} value={payMode}
            onChange={(v) => set('payMode', v as ProspectData['payMode'])} />
          {payMode === 'range' && (
            <div className="grid grid-cols-2 gap-3.5">
              <Field label={`From ($/${payUnitShort})`}>
                <NumberInput value={f.minPay ?? 0} onChange={(v) => set('minPay', v || undefined)} step={0.5} placeholder="e.g. 45" className="h-11" />
              </Field>
              <Field label={`To ($/${payUnitShort})`}>
                <NumberInput value={f.desiredPay ?? 0} onChange={(v) => set('desiredPay', v || undefined)} step={0.5} placeholder="e.g. 55" className="h-11" />
              </Field>
            </div>
          )}
          {payMode === 'starting_at' && (
            <Field label={`Starting at ($/${payUnitShort})`}>
              <NumberInput value={f.minPay ?? 0} onChange={(v) => set('minPay', v || undefined)} step={0.5} placeholder="e.g. 45" className="h-11" />
            </Field>
          )}
          {payMode === 'up_to' && (
            <Field label={`Up to ($/${payUnitShort})`}>
              <NumberInput value={f.desiredPay ?? 0} onChange={(v) => set('desiredPay', v || undefined)} step={0.5} placeholder="e.g. 55" className="h-11" />
            </Field>
          )}
          {payMode === 'exact' && (
            <Field label={`Exact pay ($/${payUnitShort})`}>
              <NumberInput value={f.minPay ?? f.desiredPay ?? 0} onChange={(v) => { set('minPay', v || undefined); set('desiredPay', v || undefined) }} step={0.5} placeholder="e.g. 50" className="h-11" />
            </Field>
          )}
          <CheckToggle checked={!!f.payNegotiable} onClick={() => set('payNegotiable', !f.payNegotiable)}>
            I&apos;m flexible on compensation
          </CheckToggle>
        </div>

        {/* 4 — Best way to connect */}
        <div className="mt-6 pt-5 border-t border-dashed border-[#e2e8f0] space-y-4">
          <QuickHead n={4} title="Best way to connect with you" sub="Where should we reach out first?" />
          <RadioRow label="Mode" options={Object.entries(BEST_CONTACT_LABELS)} value={f.bestContactMethod ?? ''}
            onChange={(v) => set('bestContactMethod', (f.bestContactMethod === v ? undefined : v) as ProspectData['bestContactMethod'])} />
          {f.bestContactMethod === 'other' && (
            <Field label="How should we reach you?">
              <Input value={f.bestContactOther ?? ''} onChange={(e) => set('bestContactOther', e.target.value)} placeholder="e.g. WhatsApp, Telegram…" className="h-11" maxLength={80} />
            </Field>
          )}
        </div>
        {!quickValid && attempted && (
          <p className="text-[12px] font-semibold text-[#E5484D] mt-2">
            Add your first name, last name, and a phone number or email — so we know who we&apos;re talking to.
          </p>
        )}
      </div>

      {/* ─── Advanced details (optional, collapsed) ─── */}
      <div className="px-6 sm:px-10 mt-7">
        <button type="button" onClick={() => setAdvanced((a) => !a)}
          aria-expanded={advanced}
          className={`w-full flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left cursor-pointer transition-colors ${
            advanced ? 'bg-[#f0faf2] border-[#9DDBB6]' : 'bg-[#f8fafc] border-[#e2e8f0] hover:border-[#b8c2d4]'
          }`}>
          <span className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${advanced ? 'bg-[#1F7A44] text-white' : 'bg-white border border-[#dbe4ee] text-[#1E6B3C]'}`}>
            <Sparkles className="w-4 h-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13.5px] font-extrabold text-[#0f172a]">
              {advanced ? 'Advanced details (optional) — you can fold these away' : 'Add advanced details — optional'}
            </span>
            <span className="block text-[11.5px] text-[#64748b] mt-0.5">
              Employment type, shifts, more locations, your real rotating schedule, notes… skip anything — it all helps us match you faster.
            </span>
          </span>
          <ChevronDown className={`w-4 h-4 shrink-0 ml-auto text-[#64748b] transition-transform ${advanced ? 'rotate-180' : ''}`} />
        </button>

        {advanced && (
          <div className="space-y-7 mt-5 pt-5 border-t border-dashed border-[#e2e8f0]">

            {/* The opportunity */}
            <Block title="The opportunity" sub="What kind of work are you actually looking for?">
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <Field label="Years of experience (optional)">
                    <NumberInput value={f.experienceYears ?? 0} onChange={(v) => set('experienceYears', v)} step={0.5} placeholder="e.g. 5" className="h-11" />
                  </Field>
                </div>
                <ChipRow label="Employment type — pick any" options={EMPLOYMENT_TYPE_OPTIONS} selected={f.employmentTypes ?? []}
                  onToggle={(v) => set('employmentTypes', toggle(f.employmentTypes ?? [], v))} />
                <ChipRow label="Shift" options={SHIFT_OPTIONS} selected={f.shifts ?? []}
                  onToggle={(v) => set('shifts', toggle(f.shifts ?? [], v))} />
                <RadioRow label="Work basis" options={Object.entries(WORK_BASIS_LABELS)} value={f.workBasis ?? 'any'}
                  onChange={(v) => set('workBasis', v as ProspectData['workBasis'])} />
                <ChipRow label="Settings you've worked in (optional)" options={WORK_SETTING_OPTIONS} selected={f.settingsWorkedIn ?? []}
                  onToggle={(v) => set('settingsWorkedIn', toggle(f.settingsWorkedIn ?? [], v))} />
              </div>
            </Block>

            {/* More locations — the primary city/state/travel row lives in the quick part */}
            <Block title="More locations (optional)" sub="Open to more than one area? Add them — travelers, this one's for you.">
              <div className="space-y-2.5">
                {extraLocations.map((xloc, i) => (
                  <div key={i + 1} className="flex items-end gap-2 rounded-2xl border border-[#eaeef5] bg-[#fafbff] px-3.5 py-3">
                    <div className="flex-1 grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <Field label="City"><Input value={xloc.city} onChange={(e) => setLoc(i + 1, { city: e.target.value })} placeholder="Atlanta" className="h-10" /></Field>
                      <Field label="State (US)"><SelectLike className="h-10" value={xloc.state} onChange={(v) => setLoc(i + 1, { state: v })} options={[['', 'Any state…'], ...US_STATES]} /></Field>
                      <Field label="Radius (mi)">
                        <NumberInput value={xloc.radiusMiles ?? 0} onChange={(v) => setLoc(i + 1, { radiusMiles: v || undefined })} step={5} placeholder="50" className="h-10" />
                      </Field>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => set('locations', (f.locations ?? []).filter((_, j) => j !== i + 1))}
                      className="h-9 text-[#E5484D] hover:bg-[#FDEEEE] mb-0.5">Remove</Button>
                  </div>
                ))}
                <Button variant="outline" onClick={() => set('locations', [...(f.locations ?? []), { city: '', state: '', radiusMiles: undefined }])}
                  className="h-10 border-dashed border-[#9DDBB6] text-[#1E6B3C] font-bold gap-1.5">
                  <MapPin className="w-4 h-4" /> Add another location
                </Button>
                <Field label="Earliest start date (optional)">
                  <Input type="date" value={f.startDate ?? ''} onChange={(e) => set('startDate', e.target.value)} className="h-11" />
                </Field>
              </div>
            </Block>

            {/* Availability */}
            <Block title="Your availability" sub="Healthcare schedules aren't Monday–Friday. Show us your real pattern.">
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {([
                    { mode: 'fixed', title: 'Same every week', sub: 'One repeating week' },
                    { mode: 'cycle', title: 'Rotating schedule', sub: 'Repeats every 1–4 weeks' },
                    { mode: 'unknown', title: 'Not released yet', sub: 'Schedule comes out in blocks' },
                  ] as const).map((o) => (
                    <button key={o.mode} type="button" onClick={() => setAvailability({ mode: o.mode })}
                      className={`rounded-2xl border px-4 py-3 text-left cursor-pointer transition-colors ${
                        availability.mode === o.mode ? 'bg-[#E9F5EC] border-[#9DDBB6]' : 'bg-[#f8fafc] border-[#e2e8f0] hover:border-[#b8c2d4]'
                      }`}>
                      <div className={`text-[13px] font-bold ${availability.mode === o.mode ? 'text-[#1E6B3C]' : 'text-[#334155]'}`}>{o.title}</div>
                      <div className="text-[11.5px] text-[#94a3b8] mt-0.5">{o.sub}</div>
                    </button>
                  ))}
                </div>

                {availability.mode === 'unknown' && (
                  <div className="rounded-2xl border border-[#eaeef5] bg-[#fafbff] px-4 py-4 space-y-3">
                    <Field label="How often is your schedule released?">
                      <SelectLike value={availability.releaseCadence ?? 'biweekly'} onChange={(v) => setAvailability({ releaseCadence: v as Availability['releaseCadence'] })}
                        options={[['weekly', 'Weekly'], ['biweekly', 'Every 2 weeks'], ['monthly', 'Monthly'], ['unpredictable', 'It varies']]} />
                    </Field>
                    <Field label="Anything we should know about your schedule? (optional)">
                      <textarea value={availability.timeOffNotes ?? ''} onChange={(e) => setAvailability({ timeOffNotes: e.target.value })} rows={2} maxLength={500}
                        placeholder="e.g. I pick up extra shifts when posted…"
                        className="w-full rounded-xl border border-[#d8dee9] px-3.5 py-2.5 text-[14px] outline-none focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] resize-none" />
                    </Field>
                  </div>
                )}

                {availability.mode === 'fixed' && (
                  <WeekEditor idx={0} week={(availability.weeks ?? [])[0] ?? { shift: 'day', window: '', days: Array(7).fill('available') as DayStatus[] }}
                    label="Your week" onWeek={(p) => setWeek(0, p)} onCycleDay={(d) => cycleDay(0, d)} />
                )}

                {availability.mode === 'cycle' && (
                  <>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] font-bold uppercase tracking-[0.6px] text-[#334155]">Repeats every</span>
                      {([1, 2, 3, 4] as const).map((n) => (
                        <button key={n} type="button" onClick={() => setCycleWeeks(n)}
                          className={`h-8 px-3 rounded-lg text-[12px] font-bold border cursor-pointer transition-colors ${
                            (availability.cycleWeeks ?? 2) === n ? 'bg-[#1F7A44] text-white border-[#1F7A44]' : 'bg-white border-[#d8dee9] text-[#64748b] hover:border-[#b8c2d4]'
                          }`}>{n} week{n > 1 ? 's' : ''}</button>
                      ))}
                    </div>
                    {(availability.weeks ?? weekInit(availability.cycleWeeks ?? 2)).map((w, i) => (
                      <WeekEditor key={i} idx={i} week={w} label={`Week ${String.fromCharCode(65 + i)}`}
                        onWeek={(p) => setWeek(i, p)} onCycleDay={(d) => cycleDay(i, d)} />
                    ))}
                  </>
                )}

                <button type="button" onClick={() => setAvailability({ openToExtraShifts: !availability.openToExtraShifts })}
                  className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-left w-full cursor-pointer transition-colors ${
                    availability.openToExtraShifts ? 'bg-[#E9F5EC] border-[#CBE8D6]' : 'bg-[#f8fafc] border-[#e2e8f0]'
                  }`}>
                  <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${availability.openToExtraShifts ? 'bg-[#1F7A44] border-[#1F7A44]' : 'bg-white border-[#cbd5e1]'}`}>
                    {availability.openToExtraShifts && <Check className="w-3 h-3 text-white" />}
                  </span>
                  <span className="text-[13px] font-semibold text-[#334155]">I&apos;m open to extra shifts on my days off</span>
                </button>
              </div>
            </Block>

            {/* Notes */}
            <Block title="Anything else?" sub="Optional — what matters most in your next role?">
              <textarea value={f.notes ?? ''} onChange={(e) => set('notes', e.target.value)} rows={3} maxLength={3000}
                placeholder="e.g. Level 1 trauma experience, no flu-season mandates, closer to family…"
                className="w-full rounded-xl border border-[#d8dee9] px-3.5 py-2.5 text-[14px] outline-none focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] resize-none" />
              <p className="text-[11.5px] text-[#94a3b8] mt-2 flex items-center gap-1.5">
                <FileUp className="w-3.5 h-3.5 shrink-0" /> You can attach your resume right after you submit.
              </p>
            </Block>
          </div>
        )}
      </div>

      {/* ─── Consent + submit ─── */}
      <div className="px-6 sm:px-10 pt-7 pb-8">
        <div className="rounded-2xl px-5 py-4" style={{ background: '#EDF5EF', borderLeft: '4px solid #4CAF50' }}>
          <div className="text-[13px] font-extrabold" style={{ color: '#0F3D33' }}>Before you submit</div>
          <div className="space-y-2 mt-2.5">
            {[
              'My information is accurate to the best of my knowledge.',
              `I understand this profile is shared with ${info.company} for recruitment purposes.`,
              'I can request changes or removal of my information at any time.',
            ].map((t) => (
              <div key={t} className="flex gap-2.5 items-start">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-[1px]" style={{ color: '#2E7D32' }} />
                <p className="text-[11.5px] leading-relaxed m-0" style={{ color: '#333B37' }}>{t}</p>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => setConsent(!consent)}
            className="mt-3.5 flex items-center gap-2.5 cursor-pointer">
            <span className={`w-5 h-5 rounded-md border flex items-center justify-center ${consent ? 'bg-[#1F7A44] border-[#1F7A44]' : 'bg-white border-[#94a3b8]'}`}>
              {consent && <Check className="w-3 h-3 text-white" />}
            </span>
            <span className="text-[12.5px] font-bold text-[#0F3D33]">I agree to the above</span>
          </button>
        </div>

        {submitError && <p className="text-[13px] font-semibold text-[#E5484D] mt-3">{submitError}</p>}
        {!consent && attempted && (
          <p className="text-[12px] font-semibold text-[#E5484D] mt-3">Please confirm you agree before submitting.</p>
        )}

        <Button onClick={submit} disabled={busy} className="font-bold gap-2 h-12 px-6 w-full sm:w-auto mt-4"
          style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)', boxShadow: '0 4px 14px rgba(31,122,68,0.30)' }}>
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          Send my preferences
        </Button>
        <p className="text-[11.5px] text-[#64748b] mt-3 flex items-center gap-1.5">
          <CalendarCheck2 className="w-3.5 h-3.5 shrink-0" />
          Your answers save automatically on this device — you can finish later.
        </p>
        <p className="text-[11.5px] text-[#94a3b8] mt-1.5 flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 shrink-0" />
          We note the country this form is opened from, so {info.company} knows where you are. Your IP address is never stored.
        </p>
      </div>
    </Shell>
  )
}

function toggle(list: string[], v: string): string[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

// Numbered header for a quick-part group — keeps the four questions
// scannable: 1 role · 2 location · 3 pay · 4 best way to connect.
function QuickHead({ n, title, sub }: { n: number; title: string; sub: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="w-6 h-6 rounded-lg bg-[#0E3B32] text-white text-[11px] font-extrabold inline-flex items-center justify-center shrink-0 mt-0.5">{n}</span>
      <div>
        <div className="text-[15px] font-extrabold tracking-tight text-[#0f172a]">{title}</div>
        <p className="text-[12.5px] text-[#64748b] mt-0.5 leading-relaxed m-0">{sub}</p>
      </div>
    </div>
  )
}

function CheckToggle({ checked, onClick, children }: { checked: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={checked}
      className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-left w-full cursor-pointer transition-colors ${
        checked ? 'bg-[#E9F5EC] border-[#CBE8D6]' : 'bg-[#f8fafc] border-[#e2e8f0] hover:border-[#b8c2d4]'
      }`}>
      <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${checked ? 'bg-[#1F7A44] border-[#1F7A44]' : 'bg-white border-[#cbd5e1]'}`}>
        {checked && <Check className="w-3 h-3 text-white" />}
      </span>
      <span className="text-[13px] font-semibold text-[#334155]">{children}</span>
    </button>
  )
}

// ─── small building blocks ───────────────────────────────────────────

function Block({ title, sub, children }: { title: string; sub: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="text-[15px] font-extrabold tracking-tight text-[#0f172a]">{title}</h3>
      <p className="text-[12.5px] text-[#64748b] mt-0.5 mb-3.5 leading-relaxed">{sub}</p>
      {children}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-[10.5px] font-bold tracking-[0.6px] uppercase text-[#334155] mb-1.5">{label}</span>
      {children}
    </label>
  )
}

function ChipRow({ label, options, selected, onToggle }: {
  label: string; options: string[]; selected: string[]; onToggle: (v: string) => void
}) {
  return (
    <div>
      <span className="block text-[10.5px] font-bold tracking-[0.6px] uppercase text-[#334155] mb-1.5">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => {
          const on = selected.includes(o)
          return (
            <button key={o} type="button" onClick={() => onToggle(o)}
              className={`h-9 px-3.5 rounded-xl border text-[13px] font-bold cursor-pointer transition-colors ${
                on ? 'bg-[#E9F5EC] border-[#9DDBB6] text-[#1E6B3C]' : 'bg-white border-[#d8dee9] text-[#64748b] hover:border-[#b8c2d4]'
              }`}>{o}</button>
          )
        })}
      </div>
    </div>
  )
}

function RadioRow({ label, options, value, onChange }: {
  label: string; options: [string, string][]; value: string; onChange: (v: string) => void
}) {
  return (
    <div>
      <span className="block text-[10.5px] font-bold tracking-[0.6px] uppercase text-[#334155] mb-1.5">{label}</span>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([v, l]) => (
          <button key={v} type="button" onClick={() => onChange(v)}
            className={`h-9 px-3.5 rounded-xl border text-[13px] font-bold cursor-pointer transition-colors ${
              value === v ? 'bg-[#E9F5EC] border-[#9DDBB6] text-[#1E6B3C]' : 'bg-white border-[#d8dee9] text-[#64748b] hover:border-[#b8c2d4]'
            }`}>{l}</button>
        ))}
      </div>
    </div>
  )
}

function SelectLike({ value, onChange, options, className = 'h-11' }: {
  value: string; onChange: (v: string) => void; options: [string, string][]; className?: string
}) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}
      className={`w-full ${className} rounded-xl border border-[#d8dee9] px-3.5 text-[14px] font-medium bg-white focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] outline-none cursor-pointer`}>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  )
}

function WeekEditor({ idx, week, label, onWeek, onCycleDay }: {
  idx: number
  week: { shift: string; window?: string; days: DayStatus[] }
  label: string
  onWeek: (patch: { shift?: 'day' | 'night' | 'evening' | 'rotating'; window?: string }) => void
  onCycleDay: (dayIdx: number) => void
}) {
  return (
    <div className="rounded-2xl border border-[#eaeef5] bg-[#fafbff] px-4 py-3.5">
      <div className="flex items-center gap-2 flex-wrap mb-3">
        <span className="w-6 h-6 rounded-lg bg-[#1F7A44] text-white text-[11px] font-extrabold inline-flex items-center justify-center">{label.replace('Week ', '')}</span>
        <span className="text-[12px] font-bold text-[#334155]">{label}</span>
        <select value={week.shift}
          onChange={(e) => onWeek({ shift: e.target.value as 'day' | 'night' | 'evening' | 'rotating' })}
          className="h-8 rounded-lg border border-[#d8dee9] bg-white px-2.5 text-[12px] font-bold text-[#334155] outline-none cursor-pointer">
          <option value="day">Day shift</option>
          <option value="night">Night shift</option>
          <option value="evening">Evening</option>
          <option value="rotating">Rotating</option>
        </select>
        <input value={week.window ?? ''} onChange={(e) => onWeek({ window: e.target.value })} placeholder="7a–7p"
          className="h-8 w-24 rounded-lg border border-[#d8dee9] bg-white px-2.5 text-[12px] font-semibold text-[#334155] outline-none" />
        <span className="ml-auto text-[10.5px] font-semibold text-[#94a3b8] hidden sm:block">tap a day: free → working → off</span>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {week.days.map((d, i) => {
          const working = d === 'work_day' || d === 'work_night'
          const off = d === 'off'
          return (
            <button key={i} type="button" onClick={() => onCycleDay(i)}
              className={`rounded-xl border py-2 px-1 text-center cursor-pointer transition-colors ${
                off ? 'bg-[#f1f5f9] border-[#e2e8f0] text-[#94a3b8]'
                  : working ? 'bg-[#0E3B32] border-[#0E3B32] text-white'
                    : 'bg-[#E9F5EC] border-[#9DDBB6] text-[#1E6B3C]'
              }`}>
              <div className="text-[10.5px] font-extrabold uppercase tracking-wide">{DAY_LABELS[i]}</div>
              <div className="text-[10px] font-bold mt-0.5">
                {off ? 'OFF' : working ? (week.shift === 'night' ? 'NIGHT' : 'WORK') : 'FREE'}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen w-full py-7 px-4"
      style={{
        background:
          'radial-gradient(1200px 600px at 10% -10%, rgba(31,122,68,0.10), transparent 60%), radial-gradient(1000px 500px at 100% 0%, rgba(26,42,108,0.08), transparent 60%), linear-gradient(180deg,#f6f8fc 0%, #eef2f9 100%)',
      }}>
      <div className="max-w-[850px] mx-auto rounded-3xl overflow-hidden border border-[#eef1f6] bg-white shadow-[0_12px_40px_rgba(15,23,42,0.08),0_30px_80px_-20px_rgba(31,122,68,0.18)]">
        {children}
      </div>
      <p className="text-center text-[11.5px] text-[#94a3b8] mt-5">Powered by VaultVerify</p>
    </div>
  )
}
