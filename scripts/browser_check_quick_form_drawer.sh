#!/bin/bash
# Recruiter-side check: candidate with the new quick-form fields → table row
# + profile drawer (specialties, pay expectation, open-to-anywhere, best way
# to connect, travel miles, more locations).
cd /home/z/my-project || exit 1

DB_URL='postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
PORT=3131
BASE="http://localhost:$PORT"
STAMP=$RANDOM
EMAIL="qf_drawer_${STAMP}@vv.test"
PASS="Test!1234"

rm -f /tmp/rt-qfd-*.png
DATABASE_URL="$DB_URL" npx next start -p $PORT > /tmp/rt-qfd-server.log 2>&1 &
SERVER_PID=$!
code=000
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/" 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 2
done
echo "== server ready (code=$code) =="

curl -s -X POST "$BASE/api/auth/signup" -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"company\":\"Drawer Check Co\"}" > /dev/null
curl -s -c /tmp/rt-qfd-cookies.txt -X POST "$BASE/api/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}" > /dev/null
SESSION=$(grep rt_session /tmp/rt-qfd-cookies.txt | awk '{print $NF}')
PRIMARY=$(curl -s -b /tmp/rt-qfd-cookies.txt "$BASE/api/prospects/links" | python3 -c 'import json,sys; d=json.load(sys.stdin); print([l["token"] for l in d["links"] if l["channel"]=="primary"][0])')

# seed via the public quick form with ALL new fields
curl -s -X POST "$BASE/api/public/prospect/$PRIMARY/submit" -H 'content-type: application/json' -d '{
  "firstName":"Kira","lastName":"Nakamura","phone":"(614) 555-0142","email":"kira2@vv.test",
  "jobTitles":"LPN","specialties":["Med-Surg","Endoscopy"],
  "payType":"hourly","payMode":"exact","minPay":52,"desiredPay":52,"payNegotiable":true,
  "openToTravelAnywhere":true,
  "locations":[{"city":"Columbus","state":"OH","radiusMiles":30},{"city":"Tucson","state":"AZ"}],
  "bestContactMethod":"other","bestContactOther":"WhatsApp",
  "consent":true
}' > /dev/null
CID=$(curl -s -b /tmp/rt-qfd-cookies.txt "$BASE/api/prospects" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(d["prospects"][0]["id"])')
echo "seeded candidate: $CID"

AB="agent-browser"
$AB set viewport 1440 900 || true
$AB cookies clear || true
$AB cookies set rt_session "$SESSION" || true
$AB open "$BASE/" || true
$AB wait --text "Checklists" || true
$AB wait 1500
$AB find role button click --name "Later" 2>/dev/null || true
$AB wait 400
$AB find role button click --name "Candidates" 2>/dev/null || $AB find text "Candidates" click || true
$AB wait --text "My candidates" || true
$AB wait --text "Kira Nakamura" || true
$AB wait 1500
$AB screenshot /tmp/rt-qfd-01-table.png || true
echo; echo "--- table row text ---"
$AB snapshot 2>&1 | grep -o "Kira Nakamura\|Med-Surg, Endoscopy\|LPN\|Columbus · Tucson" | sort | uniq -c

echo; echo "======== Drawer: profile ========"
$AB find testid "candidate-row" click || true
$AB wait --text "Timeline" || true
$AB wait 1200
$AB screenshot /tmp/rt-qfd-02-drawer.png || true
echo; echo "--- drawer text sanity (expect every new field) ---"
$AB snapshot 2>&1 | grep -o "Kira Nakamura\|Specialties\|Med-Surg, Endoscopy\|Expectation\|\$52/hr\|Flexible on pay\|Open to travel anywhere\|Other — WhatsApp\|Columbus, OH (30 mi)\|Tucson, AZ" | sort | uniq -c

# cleanup
curl -s -b /tmp/rt-qfd-cookies.txt -X DELETE "$BASE/api/prospects/$CID" > /dev/null 2>&1
kill $SERVER_PID 2>/dev/null
pkill -f "next-server" 2>/dev/null
echo; echo "== done =="
