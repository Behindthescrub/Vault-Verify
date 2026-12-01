// Production smoke test: quick-part upgrade fields against the live deploy.
const BASE = 'https://vault-verify.vercel.app'
const results = []
function check(name, ok, extra = '') {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`)
}
let cookie = ''
async function req(path, { method = 'GET', body, auth = true } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(auth && cookie ? { cookie } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const setCookie = res.headers.get('set-cookie')
  if (setCookie) cookie = setCookie.split(';')[0]
  let data = null
  try { data = await res.json() } catch { /* no body */ }
  return { status: res.status, data }
}

const EMAIL = `prod_qf_${Date.now()}@vv.test`
let r = await req('/api/auth/signup', { method: 'POST', body: { email: EMAIL, password: 'Test!1234', company: 'Prod QF Smoke' }, auth: false })
check('signup', r.status === 200 || r.status === 201, `status ${r.status}`)
r = await req('/api/auth/login', { method: 'POST', body: { email: EMAIL, password: 'Test!1234' }, auth: false })
check('login', r.status === 200, `status ${r.status}`)
const primary = (await req('/api/prospects/links')).data.links.find((l) => l.channel === 'primary')
check('primary link', !!primary?.token)

// new quick-form fields against production
r = await req(`/api/public/prospect/${primary.token}/submit`, {
  method: 'POST', auth: false,
  body: {
    firstName: 'Prod', lastName: 'Smoke', phone: '5550001234', email: `prodsmoke_${Date.now()}@vv.test`,
    jobTitles: 'LPN', specialties: ['ICU', 'Telemetry'],
    payType: 'weekly', payMode: 'up_to', desiredPay: 2600,
    openToTravelAnywhere: true,
    locations: [{ city: 'Phoenix', state: 'AZ', radiusMiles: 40 }],
    bestContactMethod: 'other', bestContactOther: 'WhatsApp',
    consent: true,
  },
})
check('new-fields submission accepted', r.status === 200 && r.data.ok === true, `status ${r.status}`)
r = await req('/api/prospects')
const d = r.data.prospects[0]?.data ?? {}
check('specialties round-trip', JSON.stringify(d.specialties) === JSON.stringify(['ICU', 'Telemetry']), JSON.stringify(d.specialties))
check('pay up_to weekly round-trip', d.payMode === 'up_to' && d.payType === 'weekly' && d.desiredPay === 2600 && d.minPay == null, JSON.stringify({ payMode: d.payMode, payType: d.payType, minPay: d.minPay, desiredPay: d.desiredPay }))
check('open-to-anywhere + best contact other round-trip', d.openToTravelAnywhere === true && d.bestContactMethod === 'other' && d.bestContactOther === 'WhatsApp', JSON.stringify({ a: d.openToTravelAnywhere, m: d.bestContactMethod, o: d.bestContactOther }))
check('travel miles round-trip', d.locations?.[0]?.radiusMiles === 40, JSON.stringify(d.locations))

// guardrail: bad pay mode rejected
r = await req(`/api/public/prospect/${primary.token}/submit`, {
  method: 'POST', auth: false,
  body: { firstName: 'Bad', lastName: 'Mode', phone: '5550009999', payMode: 'whenever', consent: true },
})
check('invalid pay mode rejected', r.status === 400, `status ${r.status}`)

// cleanup
for (const row of (await req('/api/prospects')).data.prospects) {
  await req(`/api/prospects/${row.id}`, { method: 'DELETE' })
}
check('cleanup', (await req('/api/prospects')).data.prospects.length === 0)

const failed = results.filter((x) => !x.ok)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
if (failed.length > 0) { console.log('FAILED:', failed.map((f) => f.name).join(' | ')); process.exit(1) }
