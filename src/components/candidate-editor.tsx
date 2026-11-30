'use client'

// Manual-add / edit candidate dialog — one editor for every path:
// the "Add candidate manually" button. Same quick+optional-details pattern
// as the public candidate form, plus an ATS stage picker.

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NumberInput } from '@/components/number-input'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/client-api'
import {
  PAY_TYPE_LABELS, WORK_BASIS_LABELS, TRAVEL_LABELS,
  type LocationPref,
} from '@/lib/prospect'
import { STAGES, STAGE_LABELS, type Stage } from '@/lib/pipeline'
import { ChevronDown, Loader2, Plus, Sparkles, UserPlus } from 'lucide-react'

export type ManualForm = {
  name: string
  phone: string
  email: string
  interest: string
  remarks: string
  stage: Stage
  jobTitles: string
  specialty: string
  experienceYears: number
  employmentTypes: string[]
  shifts: string[]
  workBasis: 'full_time' | 'part_time' | 'prn' | 'any'
  payType: 'hourly' | 'weekly' | 'monthly' | 'annual' | 'per_shift' | 'per_visit'
  minPay: number
  desiredPay: number
  travelPreference: 'local' | 'travel' | 'relocate'
  locations: LocationPref[]
  startDate: string
  notes: string
  advanced: boolean
}

const BLANK: ManualForm = {
  name: '', phone: '', email: '', interest: '', remarks: '',
  stage: 'new',
  jobTitles: '', specialty: '', experienceYears: 0,
  employmentTypes: [], shifts: [], workBasis: 'any',
  payType: 'hourly', minPay: 0, desiredPay: 0,
  travelPreference: 'travel', locations: [{ city: '', state: '', radiusMiles: undefined }],
  startDate: '', notes: '', advanced: false,
}

function toggle(list: string[], v: string): string[] {
  return list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
}

export function CandidateEditor({ open, onOpenChange, onSaved, onOpenCandidate }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved: () => void
  onOpenCandidate?: (id: string) => void
}) {
  const [m, setM] = useState<ManualForm>(BLANK)
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState('')

  const setMf = <K extends keyof ManualForm>(key: K, value: ManualForm[K]) =>
    setM((s) => ({ ...s, [key]: value }))

  async function save() {
    if (m.name.trim().length < 2) {
      setCreateError('Add the candidate\u2019s name.')
      return
    }
    if (!m.phone.trim() && !m.email.trim()) {
      setCreateError('Add a phone number or an email — some way to reach this candidate.')
      return
    }
    setCreating(true)
    setCreateError('')
    try {
      const locations = m.advanced
        ? m.locations.filter((l) => l.city.trim() !== '' || l.state.trim() !== '')
        : []
      const d = await api<{ prospect: { id: string } }>('/api/prospects', {
        method: 'POST',
        body: JSON.stringify({
          name: m.name.trim(),
          phone: m.phone.trim() || undefined,
          email: m.email.trim() || undefined,
          interest: m.interest.trim() || undefined,
          remarks: m.remarks.trim() || undefined,
          stage: m.stage,
          data: m.advanced ? {
            jobTitles: m.jobTitles.trim() || undefined,
            specialty: m.specialty.trim() || undefined,
            experienceYears: m.experienceYears > 0 ? m.experienceYears : undefined,
            employmentTypes: m.employmentTypes.length ? m.employmentTypes : undefined,
            shifts: m.shifts.length ? m.shifts : undefined,
            workBasis: m.workBasis !== 'any' ? m.workBasis : undefined,
            payType: m.minPay > 0 || m.desiredPay > 0 ? m.payType : undefined,
            minPay: m.minPay > 0 ? m.minPay : undefined,
            desiredPay: m.desiredPay > 0 ? m.desiredPay : undefined,
            travelPreference: m.travelPreference,
            locations: locations.length ? locations : undefined,
            startDate: m.startDate || undefined,
            notes: m.notes.trim() || undefined,
          } : undefined,
        }),
      })
      onOpenChange(false)
      onSaved()
      if (d.prospect?.id && onOpenCandidate) onOpenCandidate(d.prospect.id)
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : 'Failed to create')
    } finally {
      setCreating(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto pb-0">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><UserPlus className="w-4 h-4 text-[#1F7A44]" /> Add candidate manually</DialogTitle>
            <DialogDescription>
              Someone you already know? Add them here — they show up in My candidates like a link submission. Only the name and one way to reach them are needed.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="m-name" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Name *</Label>
                <Input id="m-name" value={m.name} onChange={(e) => setMf('name', e.target.value)} placeholder="Jordan Miles" className="h-10 mt-1.5" maxLength={160} />
              </div>
              <div>
                <Label htmlFor="m-interest" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Reaching out about (optional)</Label>
                <Input id="m-interest" value={m.interest} onChange={(e) => setMf('interest', e.target.value)} placeholder="ICU RN travel contracts" className="h-10 mt-1.5" maxLength={160} />
              </div>
              <div>
                <Label htmlFor="m-phone" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Phone</Label>
                <Input id="m-phone" value={m.phone} onChange={(e) => setMf('phone', e.target.value)} placeholder="(555) 555-5555" className="h-10 mt-1.5" maxLength={40} />
              </div>
              <div>
                <Label htmlFor="m-email" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Email</Label>
                <Input id="m-email" type="email" value={m.email} onChange={(e) => setMf('email', e.target.value)} placeholder="jordan@email.com" className="h-10 mt-1.5" maxLength={160} />
              </div>
            </div>

            {/* Stage */}
            <div>
              <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Stage</Label>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {STAGES.filter((s) => s !== 'archived').map((s) => (
                  <button key={s} type="button" onClick={() => setMf('stage', s)}
                    className={`h-9 px-3 rounded-xl border text-[12px] font-bold cursor-pointer transition-colors ${
                      m.stage === s ? 'bg-[#1F7A44] text-white border-[#1F7A44]' : 'bg-white border-[#d8dee9] text-[#64748b] hover:border-[#b8c2d4]'
                    }`}>
                    {STAGE_LABELS[s]}
                  </button>
                ))}
              </div>
              <p className="text-[11.5px] text-[#94a3b8] mt-1.5">Where are they right now? New is fine — you can move them along anytime.</p>
            </div>

            <p className="text-[11.5px] text-[#94a3b8]">* Phone or email — either one is fine, you just need one way to reach them.</p>

            {/* Advanced details — optional, collapsed like the candidate form */}
            <button type="button" onClick={() => setMf('advanced', !m.advanced)}
              className={`w-full flex items-center gap-3 rounded-2xl border px-4 py-3 text-left cursor-pointer transition-colors ${
                m.advanced ? 'bg-[#f0faf2] border-[#9DDBB6]' : 'bg-[#f8fafc] border-[#e2e8f0] hover:border-[#b8c2d4]'
              }`}>
              <Sparkles className={`w-4 h-4 shrink-0 ${m.advanced ? 'text-[#1E6B3C]' : 'text-[#64748b]'}`} />
              <span className="min-w-0">
                <span className="block text-[13px] font-extrabold text-[#0f172a]">
                  {m.advanced ? 'Details — you can fold these away' : 'Add details (optional)'}
                </span>
                <span className="block text-[11.5px] text-[#64748b] mt-0.5">Specialty, pay, locations, availability, notes…</span>
              </span>
              <ChevronDown className={`w-4 h-4 shrink-0 ml-auto text-[#64748b] transition-transform ${m.advanced ? 'rotate-180' : ''}`} />
            </button>

            {m.advanced && (
              <div className="space-y-4 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="m-jt" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Role / job title</Label>
                    <Input id="m-jt" value={m.jobTitles} onChange={(e) => setMf('jobTitles', e.target.value)} placeholder="RN, LPN, CT Tech…" className="h-10 mt-1.5" maxLength={200} />
                  </div>
                  <div>
                    <Label htmlFor="m-spec" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Specialty</Label>
                    <Input id="m-spec" value={m.specialty} onChange={(e) => setMf('specialty', e.target.value)} placeholder="ICU, Med-Surg…" className="h-10 mt-1.5" maxLength={160} />
                  </div>
                  <div>
                    <Label htmlFor="m-exp" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Years of experience</Label>
                    <div className="mt-1.5">
                      <NumberInput id="m-exp" value={m.experienceYears} onChange={(v) => setMf('experienceYears', v)} step={0.5} placeholder="e.g. 5" className="h-10" />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="m-start" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Earliest start date</Label>
                    <Input id="m-start" type="date" value={m.startDate} onChange={(e) => setMf('startDate', e.target.value)} className="h-10 mt-1.5" />
                  </div>
                </div>

                <ManualChips label="Employment type" options={['Contract', 'Permanent', 'Ongoing', 'Locums', 'Per diem', 'Travel']}
                  selected={m.employmentTypes} onToggle={(v) => setMf('employmentTypes', toggle(m.employmentTypes, v))} />
                <ManualChips label="Shift" options={['Day', 'Night', 'Evening', 'Rotating', 'Any']}
                  selected={m.shifts} onToggle={(v) => setMf('shifts', toggle(m.shifts, v))} />
                <ManualChips label="Work basis" options={Object.entries(WORK_BASIS_LABELS).map(([v, l]) => `${v}:${l}`)}
                  selected={m.workBasis !== 'any' ? [`${m.workBasis}:${WORK_BASIS_LABELS[m.workBasis]}`] : []}
                  onToggle={(sel) => {
                    const v = sel.split(':')[0] as ManualForm['workBasis']
                    setMf('workBasis', m.workBasis === v ? 'any' : v)
                  }} />
                <ManualChips label="Travel preference" options={Object.entries(TRAVEL_LABELS).map(([v, l]) => `${v}:${l}`)}
                  selected={[`${m.travelPreference}:${TRAVEL_LABELS[m.travelPreference]}`]}
                  onToggle={(sel) => {
                    const v = sel.split(':')[0] as ManualForm['travelPreference']
                    if (v !== m.travelPreference) setMf('travelPreference', v)
                  }} />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label htmlFor="m-paytype" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Pay type</Label>
                    <select id="m-paytype" value={m.payType} onChange={(e) => setMf('payType', e.target.value as ManualForm['payType'])}
                      className="w-full h-10 mt-1.5 rounded-xl border border-[#d8dee9] px-3 text-[13.5px] font-medium bg-white outline-none focus:border-[#1F7A44]">
                      {Object.entries(PAY_TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                  <div>
                    <Label htmlFor="m-minpay" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Minimum pay</Label>
                    <div className="mt-1.5">
                      <NumberInput id="m-minpay" value={m.minPay} onChange={(v) => setMf('minPay', v)} step={0.5} placeholder="e.g. 45" className="h-10" />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="m-paydesired" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Desired pay</Label>
                    <div className="mt-1.5">
                      <NumberInput id="m-paydesired" value={m.desiredPay} onChange={(v) => setMf('desiredPay', v)} step={0.5} placeholder="e.g. 55" className="h-10" />
                    </div>
                  </div>
                </div>

                <div>
                  <Label className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Locations they&apos;d work</Label>
                  <div className="space-y-2 mt-1.5">
                    {m.locations.map((loc, i) => (
                      <div key={i} className="flex items-end gap-2 rounded-2xl border border-[#eaeef5] bg-[#fafbff] px-3 py-2.5">
                        <div className="flex-1 grid grid-cols-3 gap-2">
                          <Input value={loc.city} onChange={(e) => setMf('locations', m.locations.map((l, j) => (j === i ? { ...l, city: e.target.value } : l)))} placeholder="City" className="h-9" />
                          <Input value={loc.state} onChange={(e) => setMf('locations', m.locations.map((l, j) => (j === i ? { ...l, state: e.target.value.toUpperCase().slice(0, 2) } : l)))} placeholder="ST" className="h-9" />
                          <div>
                            <NumberInput value={loc.radiusMiles ?? 0} onChange={(v) => setMf('locations', m.locations.map((l, j) => (j === i ? { ...l, radiusMiles: v || undefined } : l)))} step={5} placeholder="mi" className="h-9" />
                          </div>
                        </div>
                        {m.locations.length > 1 && (
                          <Button variant="ghost" size="sm" onClick={() => setMf('locations', m.locations.filter((_, j) => j !== i))}
                            className="h-8 text-[#E5484D] hover:bg-[#FDEEEE]">Remove</Button>
                        )}
                      </div>
                    ))}
                    <Button variant="outline" size="sm" onClick={() => setMf('locations', [...m.locations, { city: '', state: '', radiusMiles: undefined }])}
                      className="h-9 border-dashed border-[#9DDBB6] text-[#1E6B3C] font-bold gap-1.5">
                      <Plus className="w-3.5 h-3.5" /> Location
                    </Button>
                  </div>
                </div>

                <div>
                  <Label htmlFor="m-notes" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">Notes</Label>
                  <textarea id="m-notes" value={m.notes} onChange={(e) => setMf('notes', e.target.value)} rows={2} maxLength={3000}
                    placeholder="What matters to them in the next role…"
                    className="w-full mt-1.5 rounded-xl border border-[#d8dee9] px-3.5 py-2.5 text-[14px] outline-none focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] resize-none" />
                </div>
              </div>
            )}

            <div>
              <Label htmlFor="m-remarks" className="text-[10.5px] uppercase tracking-wider font-bold text-[#334155]">First remark for the timeline (optional)</Label>
              <textarea id="m-remarks" value={m.remarks} onChange={(e) => setMf('remarks', e.target.value)} rows={2} maxLength={4000}
                placeholder="Private to you — e.g. Met at AORN conference, follow up in January. Do not call during shifts."
                className="w-full mt-1.5 rounded-xl border border-[#d8dee9] px-3.5 py-2.5 text-[14px] outline-none focus:border-[#1F7A44] focus:ring-4 focus:ring-[rgba(31,122,68,0.12)] resize-none" />
              <p className="text-[11.5px] text-[#94a3b8] mt-1.5">Dated on the timeline — never shown to the candidate.</p>
            </div>

            {createError && <div className="text-[13px] font-semibold text-[#E5484D] bg-[#FDEEEE] border-l-[3px] border-[#E5484D] rounded-md px-3.5 py-2.5">{createError}</div>}
          </div>
          <DialogFooter className="sticky bottom-0 bg-white border-t border-[#eef1f6] pt-3 pb-4 -mx-6 px-6 rounded-b-lg">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={save} disabled={creating} className="font-bold gap-2"
              style={{ background: 'linear-gradient(180deg,#2E9E5B,#1E6B3C)' }}>
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              Add candidate
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  )
}

function ManualChips({ label, options, selected, onToggle }: {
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
              className={`h-8 px-3 rounded-lg border text-[12px] font-bold cursor-pointer transition-colors ${
                on ? 'bg-[#E9F5EC] border-[#9DDBB6] text-[#1E6B3C]' : 'bg-white border-[#d8dee9] text-[#64748b] hover:border-[#b8c2d4]'
              }`}>{o.split(':')[1] ?? o}</button>
          )
        })}
      </div>
    </div>
  )
}
