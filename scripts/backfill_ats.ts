// One-time backfill: migrate existing prospect/link rows to the ATS model.
// - Prospect.status  → Prospect.stage  (+ lastContactedAt for old "contacted")
// - Prospect.remarks → first ProspectNote (kind "note") on the timeline
// - ProspectLink.channel → "primary" (db default already applied; make sure
//   exactly one active primary exists per user)
// Idempotent: safe to run more than once.
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

function stageFromStatus(status: string): string {
  switch (status) {
    case 'contacted': return 'interested'
    case 'archived': return 'archived'
    default: return 'new' // created | sent | viewed | submitted (form-filled = new lead)
  }
}

async function main() {
  const prospects = await db.prospect.findMany({
    select: {
      id: true, status: true, stage: true, remarks: true,
      createdAt: true, updatedAt: true, lastContactedAt: true,
      _count: { select: { notes: true } },
    },
  })

  let migrated = 0
  let noted = 0
  for (const p of prospects) {
    const data: Record<string, unknown> = { stage: stageFromStatus(p.status) }
    if (p.status === 'contacted' && !p.lastContactedAt) {
      data.lastContactedAt = p.updatedAt // best available signal
    }
    await db.prospect.update({ where: { id: p.id }, data })
    migrated++

    if (p.remarks.trim() !== '' && p._count.notes === 0) {
      await db.prospectNote.create({
        data: {
          prospectId: p.id,
          kind: 'note',
          body: p.remarks.trim(),
          contactedAt: p.createdAt,
        },
      })
      noted++
    }
  }

  // Links: everything pre-existing is the recruiter's main shared link.
  const links = await db.prospectLink.findMany({
    select: { id: true, userId: true, channel: true, revokedAt: true },
  })
  let linked = 0
  for (const l of links) {
    if (l.channel !== 'primary') {
      await db.prospectLink.update({ where: { id: l.id }, data: { channel: 'primary' } })
    }
    linked++
  }

  // Make sure every user with prospect activity has an active primary link
  // (users whose only link was revoked by the old regenerate flow).
  const usersWithProspects = await db.prospect.findMany({
    distinct: ['userId'],
    select: { userId: true },
  })
  let primaries = 0
  for (const { userId } of usersWithProspects) {
    const active = await db.prospectLink.findFirst({
      where: { userId, channel: 'primary', revokedAt: null },
    })
    if (!active) {
      await db.prospectLink.create({ data: { userId, channel: 'primary' } })
      primaries++
    }
  }

  console.log(
    `Backfill done: ${migrated} prospects staged, ${noted} remarks → timeline notes, ` +
    `${linked} links normalized to primary, ${primaries} missing primaries created.`,
  )
}

main()
  .catch((e) => { console.error(e); process.exit(1) })
  .finally(() => db.$disconnect())
