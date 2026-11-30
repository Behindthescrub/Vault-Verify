#!/bin/bash
# Debug: manual add dialog — verbose snapshots at every step.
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

AB="agent-browser"
$AB set viewport 1440 900 || true
$AB open "$BASE/" || true
$AB wait 1500
$AB cookies set rt_session "$SESSION" || true
$AB reload || true
$AB wait --text "Checklists" || true
$AB wait 1500

$AB find role button click --name "Candidates" || true
$AB wait --text "My candidates" || true
$AB wait 1000

echo; echo "======== open manual dialog ========"
$AB find role button click --name "Add candidate manually" || true
$AB wait 1000
echo "--- dialog snapshot ---"
$AB snapshot 2>&1 | head -45

echo; echo "======== fill ========"
$AB find label "Name *" fill "Nina Rodriguez" || true
$AB find label "Phone" fill "(555) 222-3344" || true
$AB find label "Reaching out about (optional)" fill "OR contracts" || true

echo; echo "--- filled: name value ---"
$AB find label "Name *" get value 2>/dev/null || true

echo; echo "======== click Add candidate ========"
$AB find role button click --name "Add candidate" || true
$AB wait 2500
echo "--- after click: dialog snapshot (error visible?) ---"
$AB snapshot 2>&1 | grep -iE "error|add|cancel|nina" | head -12
echo "--- full page text mentions Nina? ---"
$AB snapshot 2>&1 | grep -c "Nina Rodriguez" || true

echo; echo "======== detail dialog (Jordan) ========"
$AB find text "Jordan Miles" click || true
$AB wait 1500
$AB snapshot 2>&1 | head -40
$AB errors 2>&1 | head -5 || true

$AB close || true
kill $SERVER_PID 2>/dev/null
sleep 1
echo "done"
