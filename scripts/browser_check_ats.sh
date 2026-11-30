#!/bin/bash
# Visual walkthrough: ATS upgrade — candidate table + filters, AI paste box,
# profile drawer (timeline/history/follow-ups), prospect links + funnel,
# calendar + Today TO-DO, bell, ET clock, morning popup, public quick form.
cd /home/z/my-project || exit 1

DB_URL='postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
PORT=3120
BASE="http://localhost:$PORT"
STAMP=$RANDOM
EMAIL="ats_ui_${STAMP}@vv.test"
PASS="Test!1234"

rm -f /tmp/rt-ats-*.png /tmp/rt-ats.json
DATABASE_URL="$DB_URL" npx next start -p $PORT > /tmp/rt-ats-server.log 2>&1 &
SERVER_PID=$!
code=000
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/" 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 2
done
echo "== server ready (code=$code) =="

# ── Seed: fresh user + candidates + notes + follow-ups via API ──
SIGNUP=$(curl -s -X POST "$BASE/api/auth/signup" -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\",\"company\":\"ATS Walkthrough Co\"}")
LOGIN=$(curl -s -c /tmp/rt-ats-cookies.txt -X POST "$BASE/api/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$PASS\"}")
SESSION=$(grep rt_session /tmp/rt-ats-cookies.txt | awk '{print $NF}')
echo "session: ${SESSION:0:12}…"

J() { curl -s -b /tmp/rt-ats-cookies.txt -H 'content-type: application/json' "$@"; }

LINKS=$(J "$BASE/api/prospects/links")
PRIMARY=$(echo "$LINKS" | python3 -c 'import json,sys; d=json.load(sys.stdin); print([l["token"] for l in d["links"] if l["channel"]=="primary"][0])')
J -X POST "$BASE/api/prospects/links" -d '{"channel":"linkedin","label":"ICU nurses group blast"}' > /dev/null
J -X POST "$BASE/api/prospects/links" -d '{"channel":"whatsapp"}' > /dev/null
LINKEDIN=$(J "$BASE/api/prospects/links" | python3 -c 'import json,sys; d=json.load(sys.stdin); print([l["token"] for l in d["links"] if l["channel"]=="linkedin"][0])')
WHATSAPP=$(J "$BASE/api/prospects/links" | python3 -c 'import json,sys; d=json.load(sys.stdin); print([l["token"] for l in d["links"] if l["channel"]=="whatsapp"][0])')

# open + submit via each link (public)
curl -s "$BASE/api/public/prospect/$PRIMARY" > /dev/null
curl -s "$BASE/api/public/prospect/$PRIMARY" > /dev/null
curl -s "$BASE/api/public/prospect/$LINKEDIN" > /dev/null
curl -s -X POST "$BASE/api/public/prospect/$PRIMARY/submit" -H 'content-type: application/json' -d '{"firstName":"Krystal","lastName":"Wright","email":"krystalwrightlpn@icloud.com","phone":"(937) 361-3332","jobTitles":"LPN","specialty":"Med-Surg","locations":[{"city":"Reynoldsburg","state":"OH"}],"consent":true}' > /dev/null
curl -s "$BASE/api/public/prospect/$WHATSAPP" > /dev/null
curl -s -X POST "$BASE/api/public/prospect/$WHATSAPP/submit" -H 'content-type: application/json' -d '{"firstName":"Anna","lastName":"Lee","email":"anna@vv.test","phone":"6025551234","jobTitles":"Pharmacist","locations":[{"city":"Tucson","state":"AZ"}],"minPay":62,"payType":"hourly","consent":true}' > /dev/null

# advance Krystal: interested → submitted + contact note + follow-up tomorrow
KID=$(J "$BASE/api/prospects" | python3 -c 'import json,sys; d=json.load(sys.stdin); print([p["id"] for p in d["prospects"] if p["candidateName"]=="Krystal Wright"][0])')
AID=$(J "$BASE/api/prospects" | python3 -c 'import json,sys; d=json.load(sys.stdin); print([p["id"] for p in d["prospects"] if p["candidateName"]=="Anna Lee"][0])')
J -X PATCH "$BASE/api/prospects/$KID" -d '{"stage":"interested"}' > /dev/null
J -X PATCH "$BASE/api/prospects/$KID" -d '{"stage":"submitted","stageNote":"sent to Zanesville facility"}' > /dev/null
J -X POST "$BASE/api/prospects/$KID/notes" -d '{"body":"Called — she asked me to call back in 2 days about the Zanesville LPN role.","kind":"contact"}' > /dev/null
J -X POST "$BASE/api/prospects/$KID/notes" -d '{"body":"Wants travel stipend details in writing.","kind":"note"}' > /dev/null
J -X POST "$BASE/api/followups" -d "{\"title\":\"Call Krystal about Zanesville LPN\",\"when\":\"tomorrow 10am\",\"prospectId\":\"$KID\"}" > /dev/null
# overdue one for the bell
J -X POST "$BASE/api/followups" -d '{"title":"Send Anna the AZ pharmacist job description","dueAt":"2026-11-25T14:00:00.000Z"}' > /dev/null

AB="agent-browser"
$AB set viewport 1440 900 || true
$AB open "$BASE/" || true
$AB wait 800
$AB cookies clear || true
$AB cookies set rt_session "$SESSION" || true
$AB open "$BASE/" || true
$AB wait --text "Checklists" || true
$AB wait 2000
# dismiss the once-a-day Today popup if it auto-showed (may mount after hydration)
$AB find role button click --name "Later" 2>/dev/null || true
$AB wait 800
$AB find role button click --name "Later" 2>/dev/null || true
$AB wait 600

echo; echo "======== Candidates table ========"
$AB find role button click --name "Candidates" 2>/dev/null || $AB find text "Candidates" click || true
$AB wait --text "My candidates" || true
$AB wait 1500
$AB screenshot /tmp/rt-ats-table.png || true
$AB snapshot -i 2>&1 | head -30

echo; echo "--- filters: stage + heat chips ---"
$AB find text "Interested" click 2>/dev/null || true
$AB wait 600
$AB screenshot /tmp/rt-ats-filter.png || true
$AB find role button click --name "Clear all" 2>/dev/null || $AB find text "Clear all" click 2>/dev/null || true
$AB wait 400

echo; echo "======== AI paste box ========"
$AB find testid "ai-input" fill "11/23/2026  Krystal Wright  krystalwrightlpn@icloud.com  (937) 361-3332  LPN  REYNOLDSBURG 43068 OH" || true
$AB find role button click --name "Extract" 2>/dev/null || true
$AB wait --text "Existing candidate found" || true
$AB wait 800
$AB screenshot /tmp/rt-ats-aibox.png || true
$AB find role button click --name "dismiss" 2>/dev/null || $AB find text "dismiss" click 2>/dev/null || true
$AB wait 600
echo; echo "======== Candidate drawer: timeline ========"
# click Krystal's row (preview is dismissed, so the only match is the table row)
$AB find text "Krystal Wright" click || true
$AB wait --text "Timeline" || true
$AB find text "Timeline" click 2>/dev/null || true
$AB wait 800
$AB screenshot /tmp/rt-ats-timeline.png || true
echo "--- history tab ---"
$AB find text "History" click 2>/dev/null || true
$AB wait 600
$AB screenshot /tmp/rt-ats-history.png || true
echo "--- follow-ups tab ---"
$AB find text "Follow-ups" click 2>/dev/null || true
$AB wait 600
$AB screenshot /tmp/rt-ats-followups.png || true
$AB key Escape 2>/dev/null || true
$AB wait 800

echo; echo "======== Prospect links ========"
$AB find text "Prospect links" click 2>/dev/null || true
$AB wait --text "Channel links" || true
$AB wait 1200
$AB screenshot /tmp/rt-ats-links.png || true
$AB get text "[data-testid='primary-share-url']" 2>/dev/null || true
$AB get text "[data-testid='best-channel']" 2>/dev/null || true

echo; echo "======== Calendar ========"
$AB find role button click --name "Calendar" 2>/dev/null || $AB find text "Calendar" click || true
$AB wait --text "Today's TO-DO" || true
$AB wait 1200
$AB screenshot /tmp/rt-ats-calendar.png || true
$AB snapshot -i 2>&1 | head -30

echo; echo "======== Bell ========"
$AB find role button click --name "Candidates" 2>/dev/null || true
$AB wait 1000
$AB find testid "bell" click 2>/dev/null || true
$AB wait 800
$AB screenshot /tmp/rt-ats-bell.png || true

echo; echo "======== Public quick form ========"
$AB cookies clear || true
$AB open "$BASE/?p=$PRIMARY" || true
$AB wait --text "The quick part" 2>/dev/null || $AB wait 2000
$AB screenshot /tmp/rt-ats-quickform.png || true

echo; echo "== screenshots =="
ls -la /tmp/rt-ats-*.png

# cleanup: delete seeded candidates + followups + user's extra links
J -X DELETE "$BASE/api/followups/$(J "$BASE/api/followups?range=all" | python3 -c 'import json,sys; print(json.load(sys.stdin)["followUps"][0]["id"])')" > /dev/null 2>&1
for ID in $KID $AID; do J -X DELETE "$BASE/api/prospects/$ID" > /dev/null 2>&1; done
kill $SERVER_PID 2>/dev/null
echo "== done =="
