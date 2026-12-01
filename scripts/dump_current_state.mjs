// Dump the current production DB state (no secrets) so we can decide
// exactly which rows are test data before deleting anything.
import { PrismaClient } from '@prisma/client'

const db = new PrismaClient()

const fmt = (d) => (d ? new Date(d).toISOString().slice(0, 16).replace('T', ' ') : 'null')

async function main() {
  const users = await db.user.findMany({ orderBy: { createdAt: 'asc' } })
  console.log(`\n=== USERS (${users.length}) ===`)
  for (const u of users) {
    const [sess, chk, calc, pros, links, fus, settings] = await Promise.all([
      db.session.count({ where: { userId: u.id } }),
      db.checklist.count({ where: { userId: u.id } }),
      db.calculation.count({ where: { userId: u.id } }),
      db.prospect.count({ where: { userId: u.id } }),
      db.prospectLink.count({ where: { userId: u.id } }),
      db.followUp.count({ where: { userId: u.id } }),
      db.userSettings.count({ where: { userId: u.id } }),
    ])
    console.log(
      `- ${u.email} | role=${u.role} | name=${u.name ?? '-'} | company=${u.company ?? '-'} | created=${fmt(u.createdAt)}` +
        ` | sessions=${sess} checklists=${chk} calcs=${calc} prospects=${pros} links=${links} followups=${fus} settings=${settings}`
    )
    if (settings) {
      const s = await db.userSettings.findUnique({ where: { userId: u.id } })
      console.log(
        `    settings: aiProvider=${s?.aiProvider ?? '-'} aiKeySet=${Boolean(s?.aiApiKey)} companyName=${s?.companyName ?? '-'}`
      )
    }
  }

  const links = await db.prospectLink.findMany({ orderBy: { createdAt: 'asc' } })
  console.log(`\n=== PROSPECT LINKS (${links.length}) ===`)
  for (const l of links) {
    console.log(
      `- ${l.token.slice(0, 8)}… | user=${l.userId.slice(0, 8)}… | channel=${l.channel} | label=${l.label ?? '-'} | views=${l.views} subs=${l.submissions} | revoked=${l.revokedAt ? 'yes' : 'no'} archived=${l.archivedAt ? 'yes' : 'no'} | created=${fmt(l.createdAt)}`
    )
  }

  const prospects = await db.prospect.findMany({ orderBy: { createdAt: 'asc' } })
  console.log(`\n=== PROSPECTS / CANDIDATES (${prospects.length}) ===`)
  for (const p of prospects) {
    let role = ''
    if (p.dataJson) {
      try {
        const d = JSON.parse(p.dataJson)
        role = d.roleTitle || d.interest || ''
      } catch {}
    }
    console.log(
      `- ${p.id.slice(0, 8)}… | user=${p.userId.slice(0, 8)}… | name=${p.candidateName ?? '-'} | email=${p.candidateEmail ?? '-'} | phone=${p.candidatePhone ?? '-'} | src=${p.source} stage=${p.stage} status=${p.status} | role=${role} | resume=${p.resumeFilename ?? '-'} | submitted=${fmt(p.submittedAt)} | created=${fmt(p.createdAt)}`
    )
  }

  const notes = await db.prospectNote.count()
  const history = await db.prospectStageHistory.count()
  const fus = await db.followUp.count()
  console.log(`\n=== ATS detail counts: notes=${notes} stageHistory=${history} followUps=${fus} ===`)
  if (fus) {
    for (const f of await db.followUp.findMany({ orderBy: { dueAt: 'asc' } })) {
      console.log(
        `- FU ${f.id.slice(0, 8)}… | user=${f.userId.slice(0, 8)}… | prospect=${f.prospectId ? f.prospectId.slice(0, 8) + '…' : '-'} | "${f.title}" | due=${fmt(f.dueAt)} | done=${f.doneAt ? 'yes' : 'no'} | src=${f.source}`
      )
    }
  }

  const chks = await db.checklist.findMany({ orderBy: { createdAt: 'asc' } })
  console.log(`\n=== CHECKLISTS (${chks.length}) ===`)
  for (const c of chks) {
    const resp = await db.checklistResponse.count({ where: { checklistId: c.id } })
    console.log(
      `- ${c.id.slice(0, 8)}… | user=${c.userId.slice(0, 8)}… | title=${c.title} | cand=${c.candidateName ?? '-'} | status=${c.status} | responses=${resp} | created=${fmt(c.createdAt)}`
    )
  }

  const calcs = await db.calculation.findMany({ orderBy: { createdAt: 'asc' } })
  console.log(`\n=== CALCULATIONS (${calcs.length}) ===`)
  for (const c of calcs) {
    console.log(`- ${c.id.slice(0, 8)}… | user=${c.userId.slice(0, 8)}… | name=${c.name} | created=${fmt(c.createdAt)}`)
  }

  const logs = await db.emailLog.findMany({ orderBy: { createdAt: 'asc' } })
  console.log(`\n=== EMAIL LOGS (${logs.length}) ===`)
  for (const l of logs) {
    console.log(
      `- to=${l.toEmail} | purpose=${l.purpose} | status=${l.status} | created=${fmt(l.createdAt)}`
    )
  }

  const sessions = await db.session.findMany({ orderBy: { createdAt: 'asc' } })
  console.log(`\n=== SESSIONS (${sessions.length}) ===`)
  for (const s of sessions) {
    console.log(
      `- user=${s.userId.slice(0, 8)}… | created=${fmt(s.createdAt)} | expires=${fmt(s.expiresAt)} | lastActivity=${fmt(s.lastActivityAt)}`
    )
  }

  const ps = await db.platformSetting.findUnique({ where: { id: 'main' } })
  if (ps) {
    console.log(
      `\n=== PLATFORM SETTING: sender=${ps.brevoSenderEmail} | testMode=${ps.emailTestMode} | idleTimeout=${ps.idleTimeoutHours}h | brevoKeySet=${Boolean(ps.brevoApiKey)} | gsaKeySet=${Boolean(ps.gsaApiKey)}`
    )
  }
  const tmpls = await db.emailTemplate.count()
  const st = await db.skillTemplate.count()
  const sk = await db.skill.count()
  console.log(`=== LIBRARY: emailTemplates=${tmpls} skillTemplates=${st} skills=${sk}`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
