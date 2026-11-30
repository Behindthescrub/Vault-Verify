// Create sessions for the browser walkthrough: superadmin + recruiter.
import { PrismaClient } from '@prisma/client'
import { randomBytes } from 'crypto'
const prisma = new PrismaClient({ datasources: { db: { url: 'postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require' } } })
const admin = await prisma.user.findFirst({ where: { email: 'shaswatpandey0047@gmail.com' } })
const david = await prisma.user.findFirst({ where: { email: 'david@medstalent.com' } })
const a = randomBytes(24).toString('hex')
const d = randomBytes(24).toString('hex')
await prisma.session.create({ data: { token: a, userId: admin.id, expiresAt: new Date(Date.now() + 86400_000) } })
await prisma.session.create({ data: { token: d, userId: david.id, expiresAt: new Date(Date.now() + 86400_000), lastActivityAt: new Date(Date.now() - 120_000) } })
console.log(JSON.stringify({ admin: a, david: d }))
await prisma.$disconnect()
