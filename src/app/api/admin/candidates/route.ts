import { NextResponse } from 'next/server'
import { getCurrentUser, isSuperadmin } from '@/lib/auth'
import { buildCandidateRows } from '@/lib/admin-candidates'

// GET /api/admin/candidates — the master candidate list ("farming" view).
// Every farmed candidate across ALL recruiter accounts with the source of
// entry tagged (skills checklist / manual entry / prospect link / manual add).
// Recruiters themselves only ever see their own rows (all /api/prospects and
// /api/checklists queries are userId-scoped); this view is superadmin-only.
export async function GET() {
  const user = await getCurrentUser()
  if (!user || !isSuperadmin(user)) return NextResponse.json({ error: 'Superadmin access required' }, { status: 403 })
  try {
    const rows = await buildCandidateRows()
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000
    const stats = {
      total: rows.length,
      checklists: rows.filter((r) => r.kind === 'checklist').length,
      checklistsCompleted: rows.filter((r) => r.kind === 'checklist' && r.status === 'submitted').length,
      prospects: rows.filter((r) => r.kind === 'prospect').length,
      prospectLinks: rows.filter((r) => r.source === 'prospect_link').length,
      manualAdds: rows.filter((r) => r.source === 'prospect_manual').length,
      thisWeek: rows.filter((r) => (r.activityAt ?? r.createdAt).getTime() > weekAgo).length,
    }
    return NextResponse.json({ candidates: rows, stats })
  } catch (e) {
    console.error('[api/admin/candidates] GET failed:', e)
    return NextResponse.json({ error: 'Failed to load candidates' }, { status: 500 })
  }
}
