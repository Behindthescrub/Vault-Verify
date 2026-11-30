// Shared follow-up helpers (server-side).

import { db } from '@/lib/db'

// Recompute the denormalized "earliest open follow-up" stamp on a prospect.
export async function refreshNextFollowUp(prospectId: string) {
  const earliest = await db.followUp.findFirst({
    where: { prospectId, doneAt: null },
    orderBy: { dueAt: 'asc' },
  })
  await db.prospect
    .update({ where: { id: prospectId }, data: { nextFollowUpAt: earliest?.dueAt ?? null } })
    .catch(() => {})
}
