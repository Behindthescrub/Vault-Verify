#!/bin/bash
# Visual walkthrough: "My candidates" (one shared link + list + manual add)
# and the candidate-facing quick form. Production build, david's account.
cd /home/z/my-project || exit 1

DB_URL='postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
PORT=3120
BASE="http://localhost:$PORT"
SESSION="3faf67cac594584fc56945a6fb49d7d49919171521db2221"
LINK_TOKEN="cmx3n7whm0005saisgle0v62u"

DATABASE_URL="$DB_URL" npx next start -p $PORT > /tmp/rt-prospect.log 2>&1 &
SERVER_PID=$!
code=000
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/" 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 2
done
echo "== server ready (code=$code) =="

AB="agent-browser"
$AB set viewport 1440 900 || true
$AB cookies clear || true
$AB cookies set rt_session "$SESSION" || true
$AB open "$BASE/" || true
$AB wait --text "Checklists" || true
$AB wait 1500

echo; echo "======== Candidates tab ========"
$AB find role button click --name "Candidates" 2>/dev/null || $AB find text "Candidates" click || true
$AB wait --text "My candidates" || true
$AB wait 1500
$AB screenshot /tmp/rt-candidates.png || true
$AB snapshot -i 2>&1 | head -40

echo; echo "--- share URL present? ---"
$AB get text "[data-testid='share-url']" 2>/dev/null || true

echo; echo "======== Manual add dialog ========"
$AB find role button click --name "Add candidate manually" 2>/dev/null || $AB find text "Add candidate manually" click || true
$AB wait --text "Reaching out about" || true
$AB wait 800
$AB find label "Name *" fill "Nina Rodriguez" 2>/dev/null || true
$AB find label "Phone" fill "(555) 222-3344" 2>/dev/null || true
$AB screenshot /tmp/rt-manual-dialog.png || true
$AB find role button click --name "Add candidate" 2>/dev/null || $AB find text "Add candidate" click || true
$AB wait --text "Nina Rodriguez" || true
$AB wait 800
$AB screenshot /tmp/rt-candidates-after-manual.png || true

echo; echo "======== Public quick form ========"
$AB open "$BASE/?p=$LINK_TOKEN" || true
$AB wait --text "The quick part" || true
$AB wait 1200
$AB screenshot /tmp/rt-quick-form.png || true
$AB snapshot -i 2>&1 | head -30

echo; echo "--- expand advanced ---"
$AB find text "Add advanced details" click 2>/dev/null || $AB find role button click --name "Add advanced details" || true
$AB wait --text "Rotating schedule" || true
$AB wait 500
$AB screenshot --full /tmp/rt-advanced-form.png || true

echo; echo "--- fill quick + submit ---"
$AB find label "First name *" fill "Maya" 2>/dev/null || true
$AB find label "Last name *" fill "Chen" 2>/dev/null || true
$AB find label "Phone *" fill "(555) 444-5566" 2>/dev/null || true
$AB find label "What role are you looking for?" fill "CT Tech" 2>/dev/null || true
$AB find text "I agree to the above" click 2>/dev/null || true
$AB screenshot /tmp/rt-form-filled.png || true
$AB find role button click --name "Send my preferences" 2>/dev/null || $AB find text "Send my preferences" click || true
$AB wait --text "Thank you, Maya" || true
$AB wait 800
$AB screenshot /tmp/rt-thankyou.png || true

echo; echo "======== Recruiter sees the new submission ========"
$AB open "$BASE/" || true
$AB wait --text "Checklists" || true
$AB find role button click --name "Candidates" 2>/dev/null || true
$AB wait --text "My candidates" || true
$AB wait 1200
$AB snapshot 2>&1 | grep -c "Maya Chen" || true
$AB screenshot /tmp/rt-candidates-final.png || true
echo "console errors:"
$AB errors 2>&1 | head -5 || true

$AB close || true
kill $SERVER_PID 2>/dev/null
sleep 1
echo "done"
