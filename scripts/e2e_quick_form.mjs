// E2E for the quick-part upgrade — the four numbered quick-form groups:
//   1) role: job title + specialties (multiple, "+ add")
//   2) location: city + state (US) + travel miles + open-to-anywhere
//   3) pay: unit (hr/week) + mode (range / starting at / up to / exact)
//   4) best way to connect: text / call / email / other (+ medium)
// Runs against the dev server with the hosted DB, creates its own test
// recruiter, cleans up after itself. Legacy payloads must keep passing.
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

const EMAIL = `quickform_test_${Date.now()}@vv.test`
const PASSWORD = 'Test!1234'

// ─── 1. Signup + primary link ──────────────────────────────────────
let r = await req('/api/auth/signup', { method: 'POST', body: { email: EMAIL, password: PASSWORD, company: 'Quick Form Test Co' }, auth: false })
check('signup', r.status === 200 || r.status === 201, `status ${r.status}`)
r = await req('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: PASSWORD }, auth: false })
check('login', r.status === 200, `status ${r.status}`)

r = await req('/api/prospects/links')
const primary = r.data.links?.find((l) => l.channel === 'primary')
check('primary link auto-creates', !!primary?.token)

async function submitForm(token, payload) {
  return req(`/api/public/prospect/${token}/submit`, {
    method: 'POST',
    auth: false,
    body: { consent: true, ...payload },
  })
}

// ─── 2. New quick-form fields round-trip ───────────────────────────
r = await submitForm(primary.token, {
  firstName: 'Jordan', lastName: 'Miles', phone: '(614) 555-0134', email: 'jordan@vv.test',
  jobTitles: 'RN',
  specialties: ['ICU', 'Med-Surg'],
  payType: 'hourly', payMode: 'range', minPay: 45, desiredPay: 55,
  openToTravelAnywhere: true,
  locations: [{ city: 'Columbus', state: 'OH', radiusMiles: 30 }],
  bestContactMethod: 'other', bestContactOther: 'WhatsApp',
})
check('full new-fields submission ok', r.status === 200 && r.data.ok === true, `status ${r.status}`)

r = await submitForm(primary.token, {
  firstName: 'Priya', lastName: 'Rao', phone: '6025550177', email: 'priya@vv.test',
  jobTitles: 'LPN', specialties: ['Endoscopy'],
  payType: 'weekly', payMode: 'starting_at', minPay: 2400,
  locations: [{ city: 'Tucson', state: 'AZ' }],
  bestContactMethod: 'text',
})
check('starting_at (weekly) submission ok', r.status === 200, `status ${r.status}`)

r = await submitForm(primary.token, {
  firstName: 'Sam', lastName: 'Ortiz', phone: '3125550188', email: 'sam@vv.test',
  jobTitles: 'CT Tech', specialties: ['Imaging'],
  payType: 'hourly', payMode: 'exact', minPay: 50, desiredPay: 50,
  bestContactMethod: 'call',
})
check('exact pay submission ok (min=max=50)', r.status === 200, `status ${r.status}`)

r = await submitForm(primary.token, {
  firstName: 'Dana', lastName: 'Kim', phone: '2065550199', email: 'dana@vv.test',
  jobTitles: 'Pharmacist', specialties: ['Retail'],
  payType: 'hourly', payMode: 'up_to', desiredPay: 70,
  locations: [{ city: 'Seattle', state: 'WA', radiusMiles: 15 }],
  bestContactMethod: 'email',
})
check('up_to pay submission ok (desired only)', r.status === 200, `status ${r.status}`)

r = await req('/api/prospects')
const rows = r.data.prospects
const jordan = rows.find((p) => p.candidateName === 'Jordan Miles')
const priya = rows.find((p) => p.candidateName === 'Priya Rao')
const sam = rows.find((p) => p.candidateName === 'Sam Ortiz')
const dana = rows.find((p) => p.candidateName === 'Dana Kim')
check('4 candidates created', rows.length === 4, `rows ${rows.length}`)

const jd = jordan?.data ?? {}
check('Jordan: specialties list round-trips', JSON.stringify(jd.specialties) === JSON.stringify(['ICU', 'Med-Surg']), JSON.stringify(jd.specialties))
check('Jordan: pay unit+mode+range round-trip', jd.payType === 'hourly' && jd.payMode === 'range' && jd.minPay === 45 && jd.desiredPay === 55, JSON.stringify({ payType: jd.payType, payMode: jd.payMode, minPay: jd.minPay, desiredPay: jd.desiredPay }))
check('Jordan: open-to-anywhere round-trips', jd.openToTravelAnywhere === true)
check('Jordan: location with travel miles round-trips', jd.locations?.[0]?.city === 'Columbus' && jd.locations?.[0]?.state === 'OH' && jd.locations?.[0]?.radiusMiles === 30, JSON.stringify(jd.locations))
check('Jordan: best contact other + medium round-trips', jd.bestContactMethod === 'other' && jd.bestContactOther === 'WhatsApp', JSON.stringify({ m: jd.bestContactMethod, o: jd.bestContactOther }))

check('Priya: starting_at weekly round-trips', priya?.data?.payType === 'weekly' && priya?.data?.payMode === 'starting_at' && priya?.data?.minPay === 2400, JSON.stringify(priya?.data))
check('Priya: best contact text round-trips', priya?.data?.bestContactMethod === 'text')
check('Sam: exact pay stored min=max', sam?.data?.payMode === 'exact' && sam?.data?.minPay === 50 && sam?.data?.desiredPay === 50, JSON.stringify({ payMode: sam?.data?.payMode, minPay: sam?.data?.minPay, desiredPay: sam?.data?.desiredPay }))
check('Dana: up_to stored desired-only', dana?.data?.payMode === 'up_to' && dana?.data?.desiredPay === 70 && dana?.data?.minPay == null, JSON.stringify({ payMode: dana?.data?.payMode, minPay: dana?.data?.minPay, desiredPay: dana?.data?.desiredPay }))

// ─── 3. Dedupe update path keeps new answers ───────────────────────
r = await submitForm(primary.token, {
  firstName: 'Jordan', lastName: 'Miles', email: 'jordan@vv.test',
  jobTitles: 'RN', specialties: ['ICU', 'Med-Surg', 'Tele'],
  payType: 'hourly', payMode: 'up_to', desiredPay: 60,
  bestContactMethod: 'text',
})
check('re-submit same email → merged, not duplicated', r.status === 200 && r.data.updated === true, `status ${r.status} updated ${r.data.updated}`)
r = await req('/api/prospects')
check('still 4 rows after dedupe merge', r.data.prospects.length === 4, `rows ${r.data.prospects.length}`)
const jordan2 = r.data.prospects.find((p) => p.candidateName === 'Jordan Miles').data
check('merge: fresher specialties win', JSON.stringify(jordan2.specialties) === JSON.stringify(['ICU', 'Med-Surg', 'Tele']), JSON.stringify(jordan2.specialties))
check('merge: new pay mode wins', jordan2.payMode === 'up_to' && jordan2.desiredPay === 60 && jordan2.minPay == null, JSON.stringify({ payMode: jordan2.payMode, minPay: jordan2.minPay, desiredPay: jordan2.desiredPay }))
check('merge: untouched fields preserved (openToTravelAnywhere)', jordan2.openToTravelAnywhere === true)
check('merge: best contact updated to text', jordan2.bestContactMethod === 'text' && jordan2.bestContactOther == null, JSON.stringify({ m: jordan2.bestContactMethod, o: jordan2.bestContactOther }))

// ─── 4. Guardrails ──────────────────────────────────────────────────
r = await submitForm(primary.token, {
  firstName: 'Bad', lastName: 'EmptySpec', phone: '5555550000',
  specialties: ['', 'ICU'],
})
check('empty specialty string rejected', r.status === 400, `status ${r.status}`)

r = await submitForm(primary.token, {
  firstName: 'Bad', lastName: 'Contact', phone: '5555550001',
  bestContactMethod: 'carrier-pigeon',
})
check('invalid best contact method rejected', r.status === 400, `status ${r.status}`)

r = await submitForm(primary.token, {
  firstName: 'Bad', lastName: 'PayMode', phone: '5555550002',
  payMode: 'negotiable-ish',
})
check('invalid pay mode rejected', r.status === 400, `status ${r.status}`)

r = await submitForm(primary.token, {
  firstName: 'Bad', lastName: 'State', phone: '5555550003',
  locations: [{ city: 'Nowhere', state: 'ZZ' }],
})
check('2-letter state accepted as free text (dropdown enforces US-only in the UI)', r.status === 200, `status ${r.status}`)

// ─── 5. Legacy payload still accepted (old data shape) ─────────────
r = await submitForm(primary.token, {
  firstName: 'Legacy', lastName: 'Shape', phone: '5555550004', email: 'legacy@vv.test',
  jobTitles: 'RN', specialty: 'ICU', // old single specialty
  payType: 'monthly', minPay: 8000, desiredPay: 9000, payFrequency: 'biweekly', // old pay fields
  travelPreference: 'relocate', // old travel radio
  locations: [{ city: 'Denver', state: 'CO', radiusMiles: 60 }],
})
check('legacy-shaped payload accepted', r.status === 200, `status ${r.status}`)
const legacy = (await req('/api/prospects')).data.prospects.find((p) => p.candidateName === 'Legacy Shape')
check('legacy single specialty stored', legacy?.data?.specialty === 'ICU', JSON.stringify(legacy?.data?.specialty))
check('legacy pay frequency + travel pref stored', legacy?.data?.payFrequency === 'biweekly' && legacy?.data?.travelPreference === 'relocate', JSON.stringify({ f: legacy?.data?.payFrequency, t: legacy?.data?.travelPreference }))

// ─── 6. Cleanup ─────────────────────────────────────────────────────
r = await req('/api/prospects')
for (const row of r.data.prospects) {
  await req(`/api/prospects/${row.id}`, { method: 'DELETE' })
}
check('cleanup candidates', (await req('/api/prospects')).data.prospects.length === 0)

const failed = results.filter((x) => !x.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
if (failed.length > 0) {
  console.log('FAILED:', failed.map((f) => f.name).join(' | '))
  process.exit(1)
}
