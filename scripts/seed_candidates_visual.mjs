// Seed candidates for the "My candidates" visual check on david's account,
// plus a share link + session. Everything created here is tracked for cleanup
// in wipe_candidates_visual.mjs.
import { PrismaClient } from '@prisma/client'
import { randomBytes } from 'crypto'
const prisma = new PrismaClient()
const user = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })

const session = randomBytes(24).toString('hex')
await prisma.session.create({ data: { token: session, userId: user.id, expiresAt: new Date(Date.now() + 86400_000) } })

const link = await prisma.prospectLink.create({ data: { userId: user.id } })

const weekA = { shift: 'night', window: '7p–7a', days: ['work_night', 'work_night', 'available', 'available', 'work_night', 'available', 'available'] }
const weekB = { shift: 'day', window: '7a–7p', days: ['available', 'work_day', 'available', 'available', 'available', 'work_day', 'work_day'] }
const full = {
  firstName: 'Jordan', lastName: 'Miles', phone: '(555) 555-5555', email: 'jordan@example.com',
  bestTimeToConnect: 'Weekdays after 3pm', timeZone: 'Eastern',
  jobTitles: 'RN', specialty: 'ICU', experienceYears: 5,
  employmentTypes: ['Travel', 'Contract'], workBasis: 'full_time', shifts: ['Night', 'Day'],
  payType: 'weekly', minPay: 2400, desiredPay: 2800, payFrequency: 'weekly', payNegotiable: false,
  travelPreference: 'travel',
  locations: [{ city: 'Atlanta', state: 'GA', radiusMiles: 100 }, { city: 'White Plains', state: 'NY', radiusMiles: 50 }],
  availability: { mode: 'cycle', cycleWeeks: 2, weeks: [weekA, weekB], openToExtraShifts: true },
  startDate: '2026-12-15', notes: 'Level 1 trauma experience preferred.', consent: true,
}
const quick = {
  firstName: 'Alicia', lastName: 'Vance', phone: '(555) 123-4567', jobTitles: 'RN', consent: true,
}
const rows = [
  {
    userId: user.id, source: 'link', linkId: link.id,
    candidateName: 'Jordan Miles', candidateEmail: 'jordan@example.com', candidatePhone: '(555) 555-5555',
    interest: null, remarks: 'Met through LinkedIn. Looking for ICU travel opportunities in 2 months. Do not call during shifts.',
    status: 'submitted', dataJson: JSON.stringify(full), submittedAt: new Date(Date.now() - 3600_000),
  },
  {
    userId: user.id, source: 'link', linkId: link.id,
    candidateName: 'Alicia Vance', candidatePhone: '(555) 123-4567',
    interest: null, remarks: '',
    status: 'submitted', dataJson: JSON.stringify(quick), submittedAt: new Date(Date.now() - 7200_000),
  },
  {
    userId: user.id, source: 'manual',
    candidateName: 'Priya Menon', candidatePhone: '(555) 987-6543',
    interest: 'Med-Surg contracts', remarks: 'Met at AORN conference. Follow up in January.',
    status: 'submitted',
    dataJson: JSON.stringify({
      firstName: 'Priya', lastName: 'Menon', phone: '(555) 987-6543', jobTitles: 'LPN', specialty: 'Med-Surg',
      experienceYears: 8, employmentTypes: ['Contract'], shifts: ['Day'], payType: 'weekly', minPay: 1450,
      travelPreference: 'local', locations: [{ city: 'Tampa', state: 'FL', radiusMiles: 60 }], consent: true,
    }),
    submittedAt: new Date(Date.now() - 10800_000),
  },
  {
    userId: user.id, source: 'link', // legacy un-submitted row → shows "Awaiting"
    candidateName: 'Dana Whitfield', candidateEmail: 'dana@example.com',
    interest: 'L&D travel contracts', remarks: 'Referral from another recruiter — wants L&D in New England.',
    status: 'viewed',
  },
]
const created = []
for (const r of rows) created.push(await prisma.prospect.create({ data: r }))

console.log(JSON.stringify({
  session, linkToken: link.token, linkId: link.id,
  prospectIds: created.map((p) => p.id),
}, null, 2))
await prisma.$disconnect()
