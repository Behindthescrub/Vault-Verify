#!/bin/bash
# Focused re-check: recruiter wizard phone field + console candidate detail
# dialog + users panel online badge.
cd /home/z/my-project || exit 1

DB_URL='postgresql://postgres.tjjquvynogdqrehsspwg:Shaswat%400047@aws-0-ap-southeast-2.pooler.supabase.com:5432/postgres?sslmode=require'
PORT=3122
BASE="http://localhost:$PORT"
ADMIN="ed093b6b3a9baa000b9e214eb704dd419c3a5f4a5fc0e460"
DAVID="06930d1491d5a02e04232784fa45537a94ccb45704dc2950"

pkill -9 -u z -f 'next-server' 2>/dev/null; pkill -9 -u z -f 'next start' 2>/dev/null; sleep 1
DATABASE_URL="$DB_URL" npx next start -p $PORT > /tmp/rt-console.log 2>&1 &
SERVER_PID=$!
code=000
for i in $(seq 1 60); do
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/" 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 2
done
echo "== server ready (code=$code) =="

AB="agent-browser --session console2"
$AB set viewport 1440 900 || true

echo; echo "======== 1. Recruiter wizard (david) ========"
$AB open "$BASE/?r=$RANDOM" || true
$AB wait 2000
$AB cookies set rt_session "$DAVID" || true
$AB open "$BASE/?r2=$RANDOM" || true
$AB wait --text "Checklists" || true
$AB wait 2500
$AB snapshot -i 2>&1 | head -20
echo "--- open wizard ---"
$AB find role button click --name "New checklist" || true
$AB wait 3000
$AB snapshot 2>&1 | grep -iE "candidate|phone|template|profession" | head -12 || true
$AB screenshot /tmp/recruiter-wizard.png || true
$AB find role button click --name "Cancel" 2>/dev/null || true
$AB press Escape 2>/dev/null || true

echo; echo "======== 2. Console: Candidates detail dialog ========"
$AB open "$BASE/console?c=$RANDOM" || true
$AB wait 2000
$AB cookies set rt_session "$ADMIN" || true
$AB open "$BASE/console?c2=$RANDOM" || true
$AB wait --text "Admin console" || true
$AB find role button click --name "Candidates" || true
$AB wait 3500
$AB snapshot 2>&1 | grep -cE "Checklist|Prospect link|Manual add" || true
echo "--- click first row (via export link ref stable trick: rows are buttons after the header) ---"
$AB eval "const btns=[...document.querySelectorAll('button')].filter(b=>b.closest('.divide-y')); btns[0]?.click(); 'clicked:'+btns.length" || true
$AB wait 2000
$AB snapshot 2>&1 | grep -iE "Farmed via|The opportunity|Contact|Download resume|recruiter" | head -10 || true
$AB screenshot /tmp/console-detail.png || true
$AB find role button click --name "Close" 2>/dev/null || true

echo; echo "======== 3. Users panel online badge ========"
$AB find role button click --name "Users & auth" || true
$AB wait 3000
$AB snapshot 2>&1 | grep -E "online now|Online now|Last online" | head -8 || true

echo; echo "======== errors ========"
$AB errors 2>&1 | head -5 || true
$AB close || true
kill $SERVER_PID 2>/dev/null; pkill -9 -u z -f "next-server" 2>/dev/null; pkill -9 -u z -f "next start" 2>/dev/null
sleep 1
echo "done"
