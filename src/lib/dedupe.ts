// Candidate duplicate detection — pure DB/JS, zero AI.
// A prospect matches when the normalized email is identical OR both share the
// same last-10 phone digits. Used by the public quick-form submit (auto-merge)
// and the AI/raw-data paste box (offer merge-or-create).

import { db } from '@/lib/db'
import { normalizeEmail, phoneDigitsOf } from '@/lib/candidate-parse'

export type DuplicateMatch = {
  id: string
  candidateName: string | null
  candidateEmail: string | null
  candidatePhone: string | null
  stage: string
  createdAt: Date
  submittedAt: Date | null
  matchedOn: 'phone' | 'email'
}

export async function findDuplicates(
  userId: string,
  contact: { email?: string | null; phone?: string | null },
  excludeId?: string,
): Promise<DuplicateMatch[]> {
  const email = contact.email ? normalizeEmail(contact.email) : null
  const phone = contact.phone ? phoneDigitsOf(contact.phone) : null
  if (!email && !phone) return []

  const rows = await db.prospect.findMany({
    where: { userId },
    select: {
      id: true, candidateName: true, candidateEmail: true, candidatePhone: true,
      stage: true, createdAt: true, submittedAt: true,
    },
    orderBy: { createdAt: 'desc' },
  })

  const out: DuplicateMatch[] = []
  for (const r of rows) {
    if (excludeId && r.id === excludeId) continue
    const matchedOn: 'phone' | 'email' | null = email && r.candidateEmail?.trim().toLowerCase() === email
      ? 'email'
      : phone && phoneDigitsOf(r.candidatePhone) === phone
        ? 'phone'
        : null
    if (matchedOn) {
      out.push({
        id: r.id,
        candidateName: r.candidateName,
        candidateEmail: r.candidateEmail,
        candidatePhone: r.candidatePhone,
        stage: r.stage,
        createdAt: r.createdAt,
        submittedAt: r.submittedAt,
        matchedOn,
      })
    }
  }
  return out.slice(0, 5)
}
