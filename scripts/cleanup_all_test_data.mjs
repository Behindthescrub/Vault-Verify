// FINAL TEST-DATA CLEANUP — production database.
// Removes every artifact created by verification scripts:
//   1. Throwaway recruiter accounts (@vv.test + e2e@test.com) — sessions,
//      links, settings cascade with them.
//   2. Junk self-test candidate rows on the owner's account
//      ("sam pa", "ii oo", "test test") — notes/history cascade; the real
//      candidate (Krystal Wright) and her follow-up stay.
//   3. Dead revoked legacy link (v1 "regenerate" flow artifact).
//   4. Test noise from the Brevo send log (test domains + purpose=test +
//      the results emails paired with the lino@example.com test completions).
// KEEPS: the owner's account, the real Meds Talent team accounts, all real
// checklists + candidate submissions, real send-log history, skills library,
// platform keys. Aborts if anything doesn't match expectations.
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

async function main() {
  const fail = (msg) => {
    console.error('ABORT — ' + msg)
    process.exit(1)
  }

  // ── 1. Throwaway test recruiter accounts ─────────────────────────────
  const testUsers = await db.user.findMany({
    where: { OR: [{ email: { endsWith: '@vv.test' } }, { email: 'e2e@test.com' }] },
    select: { id: true, email: true },
    orderBy: { createdAt: 'asc' },
  })
  console.log(`Test recruiter accounts found: ${testUsers.length}`)
  for (const u of testUsers) console.log(`  - ${u.email}`)
  if (testUsers.length > 15) fail(`expected at most 15 test users, found ${testUsers.length}`)
  const delUsers = await db.user.deleteMany({ where: { id: { in: testUsers.map((u) => u.id) } } })
  console.log(`Deleted recruiter accounts: ${delUsers.count}`)

  // ── 2. Junk self-test candidates on the owner's account ──────────────
  const admin = await db.user.findFirst({ where: { role: 'superadmin' } })
  if (!admin) fail('no superadmin account found')
  const junkNames = ['sam pa', 'ii oo', 'test test']
  const junk = await db.prospect.findMany({
    where: { userId: admin.id, candidateName: { in: junkNames } },
    select: { id: true, candidateName: true, resumeFilename: true },
  })
  console.log(`Junk test candidates on ${admin.email}: ${junk.length}`)
  for (const p of junk)
    console.log(`  - "${p.candidateName}" ${p.resumeFilename ? `(resume: ${p.resumeFilename})` : '(no resume)'}`)
  if (junk.length > 3) fail(`expected at most 3 junk candidates, found ${junk.length}`)
  // show where the 3 notes live before cascade
  for (const n of await db.prospectNote.findMany()) {
    const owner = junk.find((p) => p.id === n.prospectId)
    console.log(`  note → ${owner ? `junk "${owner.candidateName}"` : `kept prospect ${n.prospectId.slice(0, 8)}…`}: "${n.body.slice(0, 60)}"`)
  }
  const delProspects = await db.prospect.deleteMany({ where: { id: { in: junk.map((p) => p.id) } } })
  console.log(`Deleted junk candidates: ${delProspects.count}`)

  // ── 3. Dead revoked legacy link(s) ───────────────────────────────────
  const delLinks = await db.prospectLink.deleteMany({ where: { revokedAt: { not: null } } })
  console.log(`Deleted revoked legacy links: ${delLinks.count}`)

  // ── 4. Test noise in the send log ────────────────────────────────────
  const testPattern = {
    OR: [
      { toEmail: { endsWith: '@vv.test' } },
      { toEmail: { endsWith: '@test.local' } },
      { toEmail: { endsWith: '@example.com' } },
      { toEmail: 'e2e@test.com' },
      { purpose: 'test' },
    ],
  }
  const patternCount = await db.emailLog.count({ where: testPattern })
  // results emails sent to david@medstalent.com by the lino@example.com test
  // completions (Nov 30, 19:48–22:49 UTC) — paired test artifacts.
  const paired = {
    toEmail: 'david@medstalent.com',
    purpose: 'results',
    createdAt: { gte: new Date('2026-11-30T19:00:00.000Z'), lte: new Date('2026-11-30T23:00:00.000Z') },
  }
  const pairedCount = await db.emailLog.count({ where: paired })
  console.log(`Test send-log entries (patterns): ${patternCount}; paired david results: ${pairedCount}`)
  if (pairedCount > 5) fail(`expected at most 5 paired david results, found ${pairedCount}`)
  const delLogs1 = await db.emailLog.deleteMany({ where: testPattern })
  const delLogs2 = await db.emailLog.deleteMany({ where: paired })
  console.log(`Deleted send-log entries: ${delLogs1.count + delLogs2.count}`)

  // ── Final state ──────────────────────────────────────────────────────
  const users = await db.user.findMany({ orderBy: { createdAt: 'asc' }, select: { email: true, role: true } })
  console.log(`\nREMAINING USERS (${users.length}):`)
  for (const u of users) console.log(`  - ${u.email} (${u.role})`)
  const [prospects, links, notes, history, fus, logs, sessions, checklists, responses] = await Promise.all([
    db.prospect.count(),
    db.prospectLink.count(),
    db.prospectNote.count(),
    db.prospectStageHistory.count(),
    db.followUp.count(),
    db.emailLog.count(),
    db.session.count(),
    db.checklist.count(),
    db.checklistResponse.count(),
  ])
  console.log(
    `FINAL: prospects=${prospects} links=${links} notes=${notes} stageHistory=${history} followUps=${fus} sendLog=${logs} sessions=${sessions} checklists=${checklists} responses=${responses}`
  )
  const kept = await db.prospect.findFirst({
    where: { userId: admin.id },
    select: { candidateName: true, candidateEmail: true, stage: true },
  })
  console.log(`Owner's remaining candidate: ${kept?.candidateName} <${kept?.candidateEmail}> stage=${kept?.stage}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
