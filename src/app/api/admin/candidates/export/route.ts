// Superadmin — CSV export of the master candidate list (every farmed
// candidate across all recruiter accounts, with the source of entry).
import { NextRequest, NextResponse } from 'next/server'
import { getCurrentUser, isSuperadmin } from '@/lib/auth'
import { buildCandidateRows } from '@/lib/admin-candidates'

function csvCell(v: string | number | null | undefined): string {
  const s = v == null ? '' : String(v)
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export async function GET(_req: NextRequest) {
  const user = await getCurrentUser()
  if (!user || !isSuperadmin(user)) {
    return NextResponse.json({ error: 'Superadmin access required' }, { status: 403 })
  }

  const rows = await buildCandidateRows()

  const header = [
    'Name',
    'Email',
    'Phone',
    'Job title',
    'Specialty',
    'Years of experience',
    'Source of entry',
    'Status',
    'Average rating (of 4)',
    'Pay expectation',
    'Locations',
    'Availability',
    'Resume',
    'Notes',
    'Recruiter',
    'Recruiter company',
    'Farmed at',
  ]
  const lines = [header.join(',')]
  for (const r of rows) {
    lines.push(
      [
        r.name,
        r.email,
        r.phone,
        r.jobTitle,
        r.specialty,
        r.experienceYears != null ? r.experienceYears : '',
        r.sourceLabel,
        r.statusLabel,
        r.avgRating != null ? r.avgRating.toFixed(2) : '',
        r.pay,
        r.locations,
        r.availability,
        r.hasResume ? 'yes' : '',
        r.notes,
        r.recruiterEmail,
        r.recruiterCompany,
        (r.activityAt ?? r.createdAt).toISOString(),
      ]
        .map(csvCell)
        .join(','),
    )
  }

  const csv = lines.join('\n')
  const date = new Date().toISOString().slice(0, 10)
  return new NextResponse(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="master-candidates-${date}.csv"`,
    },
  })
}
