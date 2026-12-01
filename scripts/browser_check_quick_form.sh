#!/bin/bash
# Visual walkthrough: quick-part upgrade on the public candidate form —
# 1) role = job title + specialties (+ add / × remove), 2) location =
# city + US state dropdown + travel miles + open-to-anywhere, 3) pay =
# per hour/per week × Range/Starting at/Up to/Exact, 4) best way to
# connect = text/call/email/other (+ medium). Then advanced "more
# locations", submit → thank-you, and the recruiter drawer showing the
# new fields.
#
# agent-browser notes: `find text` misses icon+text buttons — use
# `find role button --name` for those; `find last` for the Nth same-
# placeholder input; plain `select` when only one <select> is on the
# page, and `eval` with the native setter for the second one (React).
cd /home/z/my-project || exit 1

DB_URL='postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
PORT=3130
BASE="http://localhost:$PORT"
STAMP=$RANDOM
EMAIL="qf_ui_${STAMP}@vv.test"
PASS="Test!1234"

rm -f /tmp/rt-qf-*.png
DATABASE_URL="$DB_URL" npx next start -p $PORT > /tmp/rt-qf-server.log 2>&1 &
SERVER_PID=$!
code=000
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/" 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 2
done
echo "== server ready (code=$code) =="

SIGNUP=$(curl -s -X POST "$BASE/api/auth/signup" -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"company\":\"Quick Form Walkthrough Co\"}")
LOGIN=$(curl -s -c /tmp/rt-qf-cookies.txt -X POST "$BASE/api/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}")
SESSION=$(grep rt_session /tmp/rt-qf-cookies.txt | awk '{print $NF}')
PRIMARY=$(curl -s -b /tmp/rt-qf-cookies.txt "$BASE/api/prospects/links" | python3 -c 'import json,sys; d=json.load(sys.stdin); print([l["token"] for l in d["links"] if l["channel"]=="primary"][0])')
echo "session: ${SESSION:0:12}…"

AB="agent-browser"
$AB set viewport 1440 900 || true
$AB cookies clear || true

echo; echo "======== Public quick form (empty) ========"
$AB open "$BASE/?p=$PRIMARY" || true
$AB wait --text "The quick part" || true
$AB wait 800
$AB screenshot /tmp/rt-qf-01-quickpart.png || true

echo; echo "======== Fill: identity + role + specialties ========"
$AB fill 'input[placeholder="Jordan"]' "Kira" || true
$AB fill 'input[placeholder="Miles"]' "Nakamura" || true
$AB fill 'input[placeholder="(555) 555-5555"]' "(614) 555-0142" || true
$AB fill 'input[placeholder="jordan@email.com"]' "kira@vv.test" || true
$AB fill 'input[placeholder^="RN, LPN"]' "LPN" || true
$AB fill 'input[placeholder^="ICU, Med-Surg"]' "Med-Surg" || true
$AB find role button click --name "Add another specialty" || true
$AB wait 300
$AB find last 'input[placeholder^="ICU, Med-Surg"]' fill "Endoscopy" || true
$AB find role button click --name "Add another specialty" || true
$AB wait 300
$AB screenshot /tmp/rt-qf-02-specialties.png || true
# remove the third (empty) row — × button
$AB find last 'button[aria-label="Remove specialty"]' click || true
$AB wait 300

echo; echo "======== Fill: location + travel + anywhere ========"
$AB fill 'input[placeholder="Atlanta"]' "Columbus" || true
$AB select 'select' 'Ohio' || true
$AB fill 'input[placeholder="e.g. 50"]' "30" || true
$AB find text "traveling anywhere if the pay is better" click || true

echo; echo "======== Fill: pay (exact per hour) + flexible ========"
$AB find text "Per hour" click || true
$AB find text "Exact pay" click || true
$AB wait 300
$AB find last 'input[placeholder="e.g. 50"]' fill "52" || true
$AB find text "flexible on compensation" click || true

echo; echo "======== Fill: best way to connect (other + WhatsApp) ========"
$AB find text "Other" click || true
$AB wait 300
$AB fill 'input[placeholder^="e.g. WhatsApp"]' "WhatsApp" || true
$AB screenshot /tmp/rt-qf-03-quickfilled.png || true

echo; echo "======== Advanced: more locations ========"
$AB find text "Add advanced details" click || true
$AB wait 500
$AB find role button click --name "Add another location" || true
$AB wait 300
$AB find last 'input[placeholder="Atlanta"]' fill "Tucson" || true
# second <select> on the page = the more-locations state (React needs the native setter)
cat <<'EOF' | $AB eval --stdin >/dev/null 2>&1 || true
const sel = document.querySelectorAll('select')[1]
const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
setter.call(sel, 'AZ')
sel.dispatchEvent(new Event('change', { bubbles: true }))
EOF
$AB wait 300
$AB screenshot /tmp/rt-qf-04-advanced.png || true

echo; echo "======== Submit → thank you ========"
$AB find text "I agree to the above" click || true
$AB find role button click --name "Send my preferences" || true
$AB wait --text "Thank you" || true
$AB wait 600
$AB screenshot /tmp/rt-qf-05-thankyou.png || true

echo; echo "======== Recruiter: candidates table + drawer ========"
$AB cookies clear || true
$AB cookies set rt_session "$SESSION" || true
$AB open "$BASE/" || true
$AB wait --text "Checklists" || true
$AB wait 1500
$AB find role button click --name "Later" 2>/dev/null || true
$AB wait 500
$AB find role button click --name "Later" 2>/dev/null || true
$AB find role button click --name "Candidates" 2>/dev/null || $AB find text "Candidates" click || true
$AB wait --text "My candidates" || true
$AB wait 1200
$AB screenshot /tmp/rt-qf-06-table.png || true
$AB find text "Kira Nakamura" click || true
$AB wait --text "Timeline" || true
$AB wait 1000
$AB screenshot /tmp/rt-qf-07-drawer.png || true
echo; echo "--- drawer text sanity (expect all the new fields) ---"
$AB snapshot 2>&1 | grep -o "Kira Nakamura\|Specialties\|Med-Surg, Endoscopy\|Expectation\|\$52/hr\|Open to travel anywhere\|Other — WhatsApp\|Columbus, OH (30 mi)\|Tucson, AZ\|Flexible on pay" | sort | uniq -c

echo; echo "== screenshots =="
ls -la /tmp/rt-qf-*.png

# cleanup: delete the seeded candidate + server
CID=$(curl -s -b /tmp/rt-qf-cookies.txt "$BASE/api/prospects" | python3 -c 'import json,sys; d=json.load(sys.stdin); ids=[p["id"] for p in d["prospects"]]; print(ids[0] if ids else "")')
[ -n "$CID" ] && curl -s -b /tmp/rt-qf-cookies.txt -X DELETE "$BASE/api/prospects/$CID" > /dev/null 2>&1
kill $SERVER_PID 2>/dev/null
pkill -f "next-server" 2>/dev/null
echo "== done =="
