#!/bin/bash
# Final visual walkthrough: recruiter "My candidates" — manual add (with
# advanced details), then the candidate detail dialog.
cd /home/z/my-project || exit 1

DB_URL='postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
PORT=3120
BASE="http://localhost:$PORT"
SESSION="3faf67cac594584fc56945a6fb49d7d49919171521db2221"

DATABASE_URL="$DB_URL" npx next start -p $PORT > /tmp/rt-prospect.log 2>&1 &
SERVER_PID=$!
code=000
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/" 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 2
done
echo "== server ready (code=$code) =="

AB="agent-browser --session fresh1"
$AB set viewport 1440 900 || true
$AB open "$BASE/?fresh=$RANDOM" || true
$AB wait 1500
$AB cookies set rt_session "$SESSION" || true
$AB open "$BASE/?fresh2=$RANDOM" || true
$AB wait --text "Checklists" || true
$AB wait 1500

$AB find role button click --name "Candidates" || true
$AB wait --text "My candidates" || true
$AB wait 1000

echo; echo "======== manual add (with advanced details) ========"
$AB find role button click --name "Add candidate manually" || true
$AB wait --text "Reaching out about" || true
$AB wait 500
$AB find label "Name *" fill "Nina Rodriguez" || true
$AB find label "Phone" fill "(555) 222-3344" || true
$AB find label "Reaching out about (optional)" fill "OR travel contracts" || true
echo "--- expand details ---"
$AB find role button click --name "Add details (optional)" 2>/dev/null || $AB find text "Add details" click || true
$AB wait --text "Years of experience" || true
$AB find label "Role / job title" fill "OR RN" || true
$AB find label "Specialty" fill "Operating Room" || true
$AB screenshot /tmp/rt-manual-dialog.png || true
$AB find role button click --name "Add candidate" || true
$AB wait --text "Nina Rodriguez" || true
$AB wait 1000
$AB screenshot /tmp/rt-candidates-after-manual.png || true
echo "--- Nina in list? ---"
$AB snapshot 2>&1 | grep -c "Nina Rodriguez" || true

echo; echo "======== badges present (Link/Manual) ========"
$AB snapshot 2>&1 | grep -oE "(Link|Manual)" | sort | uniq -c || true

echo; echo "======== detail dialog (Jordan Miles) ========"
$AB find text "Jordan Miles" click || true
$AB wait --text "Internal remarks" || true
$AB wait 600
$AB screenshot /tmp/rt-detail.png || true
$AB snapshot -i 2>&1 | head -25

echo; echo "--- availability week grid rendered? ---"
$AB snapshot 2>&1 | grep -cE "Week A|Weekly" || true

echo; echo "======== errors ========"
$AB errors 2>&1 | head -5 || true
$AB close || true
kill $SERVER_PID 2>/dev/null
sleep 1
echo "done"
