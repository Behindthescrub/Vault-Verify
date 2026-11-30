// Wipe the visual-check seed: candidates, the share link and the session
// created by seed_candidates_visual.mjs (+ walkthrough submissions).
import { PrismaClient } from '@prisma/client'
const prisma = new PrismaClient()

const user = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })
const names = ['Jordan Miles', 'Alicia Vance', 'Priya Menon', 'Dana Whitfield', 'Nina Rodriguez', 'Maya Chen']
const del = await prisma.prospect.deleteMany({ where: { userId: user.id, candidateName: { in: names } } })
const links = await prisma.prospectLink.deleteMany({ where: { userId: user.id } }) // david has no real links yet — feature ships with this change
const sess = await prisma.session.deleteMany({ where: { token: '3faf67cac594584fc56945a6fb49d7d49919171521db2221' } })
console.log(JSON.stringify({ deletedCandidates: del.count, deletedLinks: links.count, deletedSessions: sess.count }))
await prisma.$disconnect()
