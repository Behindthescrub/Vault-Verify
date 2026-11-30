// Seed one submitted prospect + one awaiting, for the visual check.
import { PrismaClient } from '@prisma/client'
import { randomBytes } from 'crypto'
const prisma = new PrismaClient()
const user = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })
const token = randomBytes(24).toString('hex')
await prisma.session.create({ data: { token, userId: user.id, expiresAt: new Date(Date.now() + 86400_000) } })

const weekA = { shift: 'night', window: '7p–7a', days: ['work_night', 'work_night', 'available', 'available', 'work_night', 'available', 'available'] }
const weekB = { shift: 'day', window: '7a–7p', days: ['available', 'work_day', 'available', 'available', 'available', 'work_day', 'work_day'] }
const data = {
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
const p1 = await prisma.prospect.create({ data: {
  userId: user.id, token: randomBytes(16).toString('hex'),
  candidateName: 'Jordan Miles', candidateEmail: 'jordan@example.com', candidatePhone: '(555) 555-5555',
  interest: 'ICU RN travel contracts',
  remarks: 'Met through LinkedIn. Looking for ICU travel opportunities in 2 months. Do not call during shifts.',
  status: 'submitted', dataJson: JSON.stringify(data), submittedAt: new Date(),
}})
const p2 = await prisma.prospect.create({ data: {
  userId: user.id, token: 'visualcheck-pending-token',
  candidateName: 'Priya Shah', candidateEmail: 'priya@example.com',
  interest: 'L&D travel contracts',
  remarks: 'Referral from another recruiter — wants L&D in New England.',
  status: 'viewed',
}})
console.log(JSON.stringify({ session: token, submittedId: p1.id, submittedToken: p1.token, pendingToken: p2.token }))
await prisma.$disconnect()
