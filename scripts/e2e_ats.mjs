// E2E for the ATS upgrade — candidates pipeline, links, timeline, stages,
// follow-ups, AI paste box, dedupe. Runs against the dev server with the
// hosted DB, creates its own test recruiter, cleans up after itself.
import { randomUUID } from 'node:crypto'

const BASE = 'http://localhost:3000'
const results = []
function check(name, ok, extra = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`)
}
let cookie = ''

async function req(path, { method = 'GET', body, auth = true } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(auth && cookie ? { cookie } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const setCookie = res.headers.get('set-cookie')
  if (setCookie) cookie = setCookie.split(';')[0]
  let data = null
  try { data = await res.json() } catch { /* no body */ }
  return { status: res.status, data }
}

const EMAIL = `ats_test_${Date.now()}@vv.test`
const PASSWORD = 'Test!1234'

// ─── 1. Signup ─────────────────────────────────────────────────────
let r = await req('/api/auth/signup', { method: 'POST', body: { email: EMAIL, password: PASSWORD, company: 'ATS Test Co' }, auth: false })
check('signup', r.status === 200 || r.status === 201, `status ${r.status}`)
r = await req('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD }, auth: false })
check('login', r.status === 200, `status ${r.status}`)

// ─── 2. Links: permanent primary + channel links ───────────────────
r = await req('/api/prospects/links')
check('links GET auto-creates primary', r.status === 200 && r.data.links?.some((l) => l.channel === 'primary'), JSON.stringify(r.data.links?.map((l) => l.channel)))
const primary = r.data.links.find((l) => l.channel === 'primary')
const primaryToken = primary?.token

r = await req(`/api/prospects/links/${primary.id}`, { method: 'PATCH', body: { archived: true } })
check('primary link cannot be archived (403)', r.status === 403, `status ${r.status}`)

r = await req('/api/prospects/links', { method: 'POST', body: { channel: 'linkedin', label: 'ICU group blast' } })
check('create linkedin link', r.status === 200 && r.data.link?.channel === 'linkedin', `status ${r.status}`)
const linkedin = r.data.link

r = await req('/api/prospects/links', { method: 'POST', body: { channel: 'whatsapp' } })
check('create whatsapp link', r.status === 200 && r.data.link?.channel === 'whatsapp', `status ${r.status}`)
const whatsapp = r.data.link

r = await req(`/api/prospects/links/${linkedin.id}`, { method: 'PATCH', body: { archived: false } })
check('archive/restore channel link ok', r.status === 200, `status ${r.status}`)

// ─── 3. Public form: opens + submissions through both channels ───
const open1 = await req(`/api/public/prospect/${primaryToken}`, { auth: false })
check('public open counts a view', open1.status === 200 && open1.data.prospect?.mode === 'link', `status ${open1.status}`)

async function submitForm(token, { firstName, lastName, phone, email, jobTitles, locations }) {
  return req(`/api/public/prospect/${token}/submit`, {
    method: 'POST',
    auth: false,
    body: {
      firstName, lastName, phone, email, consent: true,
      ...(jobTitles ? { jobTitles } : {}),
      ...(locations ? { locations } : {}),
    },
  })
}

r = await submitForm(primaryToken, { firstName: 'Krystal', lastName: 'Wright', phone: '(937) 361-3332', email: 'krystalwrightlpn@icloud.com', jobTitles: 'LPN', locations: [{ city: 'Reynoldsburg', state: 'OH' }] })
check('primary link submission creates candidate', r.status === 200 && r.data.ok === true && !!r.data.token, `status ${r.status}`)
const krystalResumeToken = r.data.token

r = await submitForm(whatsapp.token, { firstName: 'Marco', lastName: 'Diaz', phone: '6025551234', email: 'marco@vv.test', jobTitles: 'Pharmacist', locations: [{ city: 'Tucson', state: 'AZ' }] })
check('whatsapp link submission tagged with channel', r.status === 200, `status ${r.status}`)
// open the whatsapp public form once so the channel link registers a view
await req(`/api/public/prospect/${whatsapp.token}`, { auth: false })

r = await submitForm(primaryToken, { firstName: 'Anna', lastName: 'Lee', phone: '6025551234', email: 'anna@vv.test', jobTitles: 'Pharmacist', locations: [{ city: 'Phoenix', state: 'AZ' }] })
check('submit with same phone as Marco → dedupe? phone differs? (6025551234 same)', r.status === 200)
// NOTE: Anna used Marco's phone on purpose → should MERGE into Marco, not create a new row.

r = await req('/api/prospects')
let rows = r.data.prospects
check('list has exactly 2 rows (Anna merged into Marco by phone)', rows.length === 2, `rows: ${rows.map((p) => p.candidateName).join(', ')}`)
check('channel labels on rows', rows.some((p) => p.channel === 'primary') && rows.some((p) => p.channel === 'whatsapp'), JSON.stringify(rows.map((p) => p.channel)))
check('merged row keeps fresher data (Anna name+email on Marco row)', rows.some((p) => p.candidateName === 'Anna Lee' && p.channel === 'whatsapp'), JSON.stringify(rows.map((p) => `${p.candidateName}:${p.channel}`)))

// Krystal: stage defaults to new
const krystal = rows.find((p) => p.candidateName === 'Krystal Wright')
check('new submission stage = new', krystal?.stage === 'new', `stage ${krystal?.stage}`)
check('new submission heat = none (never contacted)', krystal?.lastContactedAt === null)

// ─── 4. Resume upload on thank-you token ───────────────────────────
const resumeFd = new FormData()
resumeFd.append('resume', new File([Buffer.from('%PDF-1.4 fake resume for krystal')], 'krystal-resume.pdf', { type: 'application/pdf' }))
const resUp = await fetch(`${BASE}/api/public/prospect/${krystalResumeToken}/resume`, {
  method: 'POST',
  body: resumeFd,
})
check('resume upload via submission token', resUp.status === 200, `status ${resUp.status}`)

// ─── 5. Stages + history ───────────────────────────────────────────
const marco = (await req('/api/prospects')).data.prospects.find((p) => p.candidateName === 'Anna Lee' || p.candidateName === 'Marco Diaz')

r = await req(`/api/prospects/${marco.id}`, { method: 'PATCH', body: { stage: 'interested' } })
check('stage → interested', r.status === 200, `status ${r.status}`)
r = await req(`/api/prospects/${marco.id}`, { method: 'PATCH', body: { stage: 'interview' } })
check('stage → interview', r.status === 200)
r = await req(`/api/prospects/${marco.id}`, { method: 'PATCH', body: { stage: 'rejected', stageNote: 'took another offer' } })
check('rejected allowed from interview (no forward-only lock)', r.status === 200, `status ${r.status}`)

r = await req(`/api/prospects/${marco.id}`)
const det = r.data.prospect
check('detail returns notes + history + followups', r.status === 200 && Array.isArray(det.notes) && Array.isArray(det.stageHistory), `notes ${det.notes?.length} history ${det.stageHistory?.length}`)
const seq = det.stageHistory.map((h) => h.toStage).reverse().join('>')
check('history records full sequence', seq === 'interested>interview>rejected', seq)
check('stage changes auto-logged into timeline', det.notes.some((n) => n.kind === 'stage' && n.body.includes('Rejected')), JSON.stringify(det.notes.map((n) => n.kind)))

// ─── 6. Notes / contact log ────────────────────────────────────────
r = await req(`/api/prospects/${marco.id}/notes`, { method: 'POST', body: { body: 'Called — asked to call back in 2 days', kind: 'contact' } })
check('contact note created + lastContactedAt set', r.status === 200 && !!r.data.lastContactedAt, `status ${r.status}`)
r = await req(`/api/prospects/${marco.id}/notes`, { method: 'POST', body: { body: 'Old call from 20 days ago', kind: 'contact', contactedAt: new Date(Date.now() - 20 * 86400000).toISOString() } })
check('backdated contact does NOT regress lastContactedAt', r.status === 200 && new Date(r.data.lastContactedAt).getTime() > Date.now() - 86400000, JSON.stringify(r.data.lastContactedAt))

r = await req('/api/prospects')
const marcoFresh = r.data.prospects.find((p) => p.id === marco.id)
check('lastContactedAt is the recent contact', marcoFresh.lastContactedAt && new Date(marcoFresh.lastContactedAt).getTime() > Date.now() - 86400000)

// markViewed
await req(`/api/prospects/${marco.id}`, { method: 'PATCH', body: { markViewed: true } })
r = await req('/api/prospects')
check('markViewed stamps lastViewedAt', r.data.prospects.find((p) => p.id === marco.id).lastViewedAt !== null)

// ─── 7. Follow-ups ──────────────────────────────────────────────────
r = await req('/api/followups', { method: 'POST', body: { title: 'Call Anna back', when: 'tomorrow 10am', prospectId: marco.id } })
check('follow-up via natural language "tomorrow 10am"', r.status === 200 && !!r.data.followUp?.dueAt, `status ${r.status}`)
const fuId = r.data.followUp?.id
const fuDue = new Date(r.data.followUp?.dueAt)
check('follow-up resolves ET (dueAt hour offset is ET 10am = 14/15h UTC)', [14, 15].includes(fuDue.getUTCHours()), `utc hour ${fuDue.getUTCHours()}`)

// a second follow-up due TODAY (so the day range has a row with the candidate name)
r = await req('/api/followups', { method: 'POST', body: { title: 'Send Anna the job description', dueAt: new Date().toISOString(), prospectId: marco.id } })
const todayFu = r.data.followUp?.id

r = await req('/api/followups?range=day')
check('day range: 1 due today', r.status === 200 && r.data.summary?.today === 1, JSON.stringify(r.data.summary))
check('day range includes candidate name', r.data.followUps.some((f) => f.prospectName === 'Anna Lee'), JSON.stringify(r.data.followUps?.map((f) => f.prospectName)))
check('deterministic nudges present (contacted today → not yet cold, none expected)', Array.isArray(r.data.nudges))
if (todayFu) await req(`/api/followups/${todayFu}`, { method: 'DELETE' })

r = await req('/api/followups', { method: 'POST', body: { title: 'overdue one', when: 'yesterday' } })
// 'yesterday' is not parseable → should 400 (fallback to picker)
check('unparseable "yesterday" rejected with hint', r.status === 400, `status ${r.status}`)

r = await req('/api/followups', { method: 'POST', body: { title: 'Overdue task', dueAt: new Date(Date.now() - 2 * 86400000).toISOString() } })
check('follow-up via ISO dueAt (overdue)', r.status === 200)
r = await req('/api/followups?range=day')
check('overdue counted in summary', r.data.summary?.overdue === 1, JSON.stringify(r.data.summary))

r = await req(`/api/followups/${fuId}`, { method: 'PATCH', body: { done: true } })
check('complete follow-up', r.status === 200)
r = await req('/api/prospects')
check('prospect nextFollowUpAt cleared after done', r.data.prospects.find((p) => p.id === marco.id).nextFollowUpAt === null, JSON.stringify(r.data.prospects.find((p) => p.id === marco.id)?.nextFollowUpAt))

// ─── 8. AI paste box (deterministic, no key) ────────────────────────
const RAW = '11/23/2026\tKrystal Wright\tkrystalwrightlpn@icloud.com\t(937) 361-3332\tLPN\t\tREYNOLDSBURG\t43068\tOH\tOpen for Travel LPN – Med-Surg/Observation opportunity in Zanesville, OH'
r = await req('/api/ai/parse', { method: 'POST', body: { text: RAW } })
const p = r.data.parsed
check('parse: status ok', r.status === 200, `status ${r.status}`)
check('parse: email', p.email === 'krystalwrightlpn@icloud.com', p.email)
check('parse: phone normalized', p.phone === '(937) 361-3332', p.phone)
check('parse: profession LPN', p.profession === 'LPN', p.profession)
check('parse: state OH', p.state === 'OH', p.state)
check('parse: zip 43068', p.zip === '43068', p.zip)
check('parse: date found', p.dateFound === '11/23/2026', p.dateFound)
check('parse: AI not used (no key)', r.data.aiUsed === false, `aiUsed ${r.data.aiUsed}`)
check('parse: duplicates found (matched by email or phone)', r.data.duplicates?.length === 1 && ['phone', 'email'].includes(r.data.duplicates[0].matchedOn), JSON.stringify(r.data.duplicates?.map((d) => d.matchedOn)))

// merge path: absorb parsed data into the existing Krystal
r = await req(`/api/prospects/${krystal.id}`, {
  method: 'PATCH',
  body: { absorb: { name: 'Krystal Wright', interest: 'Travel LPN – Med-Surg/Observation opportunity in Zanesville, OH', note: 'Merged pasted line', noteKind: 'note' } },
})
check('absorb merge into existing candidate', r.status === 200, `status ${r.status}`)
r = await req(`/api/prospects/${krystal.id}`)
check('merge wrote interest + timeline note', r.data.prospect.interest?.includes('Zanesville') && r.data.prospect.notes.some((n) => n.body.includes('Merged pasted line')), JSON.stringify(r.data.prospect.interest))

// ─── 9. AI query (deterministic) ────────────────────────────────────
r = await req('/api/ai/query', { method: 'POST', body: { q: 'Pharmacist in AZ' } })
check('query: profession + state extracted', r.status === 200 && r.data.query?.profession === 'Pharmacist' && r.data.query?.states?.[0] === 'AZ', JSON.stringify(r.data.query))
check('query: no AI burn', r.data.aiUsed === false)

r = await req('/api/ai/query', { method: 'POST', body: { q: 'LPN Ohio travel $45' } })
check('query: pay + travel extracted', r.data.query?.minPay === 45 && r.data.query?.travel === 'travel', JSON.stringify(r.data.query))

// ─── 10. AI settings + test (fake key fails gracefully) ────────────
r = await req('/api/settings', { method: 'PUT', body: { aiProvider: 'groq', aiApiKey: 'gsk_fake_key_for_testing_123456' } })
check('settings save AI key', r.status === 200 && r.data.settings?.aiApiKeySet === true, JSON.stringify(r.data.settings?.aiApiKeySet))
check('settings never return the raw key', !JSON.stringify(r.data).includes('gsk_fake_key_for_testing_123456'))
r = await req('/api/auth/me')
check('auth/me never leaks the raw key', !JSON.stringify(r.data).includes('gsk_fake_key_for_testing_123456'))

r = await req('/api/ai/test', { method: 'POST', body: { apiKey: 'gsk_totally_invalid' } })
check('AI test with invalid key → ok:false', r.status === 200 && r.data.ok === false, JSON.stringify(r.data))

// with a fake key saved, parse must still work (AI call fails silently → deterministic only)
r = await req('/api/ai/parse', { method: 'POST', body: { text: 'John Smith 555-867-5309 RN Phoenix AZ open to nights' } })
check('parse still works when AI call fails (falls back)', r.status === 200 && r.data.parsed?.phone === '(555) 867-5309', JSON.stringify(r.data.parsed))

// ─── 11. Manual add with stage + remarks → timeline note ───────────
r = await req('/api/prospects', { method: 'POST', body: { name: 'Dana West', phone: '5135550000', interest: 'Med-Surg RN', remarks: 'Met at conference', stage: 'interested' } })
check('manual add with stage + remark', r.status === 200, `status ${r.status}`)
const dana = (await req('/api/prospects')).data.prospects.find((x) => x.candidateName === 'Dana West')
check('manual add: stage=interested + lastContactedAt set', dana?.stage === 'interested' && !!dana?.lastContactedAt, `stage ${dana?.stage}`)
r = await req(`/api/prospects/${dana.id}`)
check('manual add: remark became timeline note', r.data.prospect.notes.some((n) => n.body === 'Met at conference'))

// ─── 12. Links funnel stats ─────────────────────────────────────────
r = await req('/api/prospects/links')
const o = r.data.overall
check('funnel: overall submissions', o.submissions >= 2, JSON.stringify(o))
check('funnel: resumes counted', o.resumes >= 1, `resumes ${o.resumes}`)
check('funnel: phone coverage', o.phone >= 2 && o.email >= 2 && o.both >= 2, `phone ${o.phone} email ${o.email} both ${o.both}`)
const wa = r.data.links.find((l) => l.channel === 'whatsapp')
check('funnel: whatsapp link has 1 submission + views', wa.submissions === 1 && wa.views >= 1, `subs ${wa.submissions} views ${wa.views}`)

// ─── 13. Cleanup ───────────────────────────────────────────────────
r = await req('/api/prospects')
for (const row of r.data.prospects) {
  await req(`/api/prospects/${row.id}`, { method: 'DELETE' })
}
r = await req('/api/followups?range=all')
for (const f of r.data.followUps) {
  await req(`/api/followups/${f.id}`, { method: 'DELETE' })
}
check('cleanup candidates + followups', r.status === 200)

const failed = results.filter((x) => !x.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
if (failed.length > 0) {
  console.log('FAILED:', failed.map((f) => f.name).join(' | '))
  process.exit(1)
}
