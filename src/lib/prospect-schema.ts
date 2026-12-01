import { z } from 'zod'
import type { ProspectData } from '@/lib/prospect'

// Zod validation for ProspectData — shared by the public submit route
// (candidate quick form) and the recruiter's manual-add route, so both
// entry points write exactly the same shape into dataJson.

const dayStatus = z.enum(['work_day', 'work_night', 'available', 'off'])

export const availabilitySchema = z.object({
  mode: z.enum(['fixed', 'cycle', 'unknown']),
  cycleWeeks: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
  weeks: z
    .array(
      z.object({
        shift: z.enum(['day', 'night', 'evening', 'rotating']),
        window: z.string().trim().max(40).optional(),
        days: z.array(dayStatus).length(7),
      }),
    )
    .max(4)
    .optional(),
  releaseCadence: z.enum(['weekly', 'biweekly', 'monthly', 'unpredictable']).optional(),
  openToExtraShifts: z.boolean().optional(),
  timeOffNotes: z.string().trim().max(500).optional(),
})

export const prospectDataSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  middleName: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  email: z.string().email().optional(),
  bestTimeToConnect: z.string().trim().max(120).optional(),
  timeZone: z.string().trim().max(60).optional(),
  jobTitles: z.string().trim().max(200).optional(),
  specialty: z.string().trim().max(160).optional(), // legacy single specialty
  specialties: z.array(z.string().trim().min(1).max(60)).max(8).optional(),
  experienceYears: z.number().min(0).max(60).optional(),
  settingsWorkedIn: z.array(z.string().trim().max(60)).max(12).optional(),
  employmentTypes: z.array(z.string().trim().max(40)).max(8).optional(),
  workBasis: z.enum(['full_time', 'part_time', 'prn', 'any']).optional(),
  shifts: z.array(z.string().trim().max(40)).max(6).optional(),
  payType: z.enum(['hourly', 'weekly', 'monthly', 'annual', 'per_shift', 'per_visit']).optional(),
  payMode: z.enum(['range', 'starting_at', 'up_to', 'exact']).optional(),
  minPay: z.number().min(0).max(10000000).optional(),
  desiredPay: z.number().min(0).max(10000000).optional(),
  payFrequency: z.enum(['weekly', 'biweekly', 'twice_monthly', 'monthly', 'flexible']).optional(),
  payNegotiable: z.boolean().optional(),
  travelPreference: z.enum(['local', 'travel', 'relocate']).optional(),
  openToTravelAnywhere: z.boolean().optional(),
  locations: z
    .array(
      z.object({
        city: z.string().trim().max(80),
        state: z.string().trim().max(30),
        radiusMiles: z.number().min(0).max(3000).optional(),
      }),
    )
    .max(10)
    .optional(),
  availability: availabilitySchema.optional(),
  bestContactMethod: z.enum(['text', 'call', 'email', 'other']).optional(),
  bestContactOther: z.string().trim().max(80).optional(),
  startDate: z.string().trim().max(20).optional(),
  notes: z.string().trim().max(3000).optional(),
  consent: z.literal(true).optional(),
})

// Manual add (recruiter): everything except the name is optional.
export const prospectDataPartial = prospectDataSchema
  .partial()
  .omit({ firstName: true, lastName: true, consent: true })

export type ProspectDataInput = z.infer<typeof prospectDataSchema>
export type ProspectDataPartialInput = z.infer<typeof prospectDataPartial>

// Split "Jordan Miles" → { firstName: 'Jordan', lastName: 'Miles' }
// ("Mary Jane Watson" → first "Mary", last "Jane Watson").
export function splitName(full: string): { firstName: string; lastName: string } {
  const t = full.trim().replace(/\s+/g, ' ')
  const idx = t.indexOf(' ')
  if (idx === -1) return { firstName: t, lastName: t }
  return { firstName: t.slice(0, idx), lastName: t.slice(idx + 1) }
}

export function buildProspectData(
  base: ProspectDataPartialInput,
  name: { firstName: string; lastName: string },
  contact: { phone?: string; email?: string },
): ProspectData {
  const data: ProspectData = {
    ...name,
    ...(contact.phone ? { phone: contact.phone } : {}),
    ...(contact.email ? { email: contact.email } : {}),
    ...base,
  }
  return data
}
