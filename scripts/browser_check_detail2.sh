#!/bin/bash
# One-off: open Jordan Miles' candidate detail dialog.
cd /home/z/my-project || exit 1

DB_URL='postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
PORT=3120
BASE="http://localhost:$PORT"
SESSION="3faf67cac594584fc56945a6fb49d7d49919171521db2221"

pkill -9 -u z -f 'next-server' 2>/dev/null; pkill -9 -u z -f 'next start' 2>/dev/null; sleep 1
DATABASE_URL="$DB_URL" npx next start -p $PORT > /tmp/rt-prospect.log 2>&1 &
SERVER_PID=$!
code=000
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/" 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 2
done
echo "== server ready (code=$code) =="

AB="agent-browser --session fresh4"
$AB set viewport 1440 900 || true
$AB open "$BASE/?v=$RANDOM" || true
$AB wait 1500
$AB cookies set rt_session "$SESSION" || true
$AB open "$BASE/?v2=$RANDOM" || true
$AB wait --text "Checklists" || true
$AB wait 1500

$AB find role button click --name "Candidates" || true
$AB wait --text "My candidates" || true
$AB wait 2000
$AB find label "Search name, specialty, remarks, city…" fill "Jordan" 2>/dev/null || true
$AB wait 2500
$AB find role button click --name "View" || true
$AB wait --text "Internal remarks" || true
$AB wait 800
$AB screenshot /tmp/rt-detail.png || true
echo "--- detail dialog content ---"
$AB snapshot 2>&1 | head -60
echo "--- week grid present? ---"
$AB snapshot 2>&1 | grep -cE "Week A|Week B" || true

$AB errors 2>&1 | head -5 || true
$AB close || true
kill $SERVER_PID 2>/dev/null; pkill -9 -u z -f "next-server" 2>/dev/null; pkill -9 -u z -f "next start" 2>/dev/null
sleep 1
echo "done"
