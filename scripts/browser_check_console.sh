#!/bin/bash
# Browser walkthrough: superadmin console (Candidates master data, Users &
# auth with online status + kill switch, Keys & access idle setting) and the
# recruiter checklist wizard phone field.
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

AB="agent-browser --session console1"
$AB set viewport 1440 900 || true

echo; echo "======== Console: Candidates master data ========"
$AB open "$BASE/console?a=$RANDOM" || true
$AB wait 1500
$AB cookies set rt_session "$ADMIN" || true
$AB open "$BASE/console?b=$RANDOM" || true
$AB wait --text "Admin console" || true
$AB wait 2000
$AB find role button click --name "Candidates" || true
$AB wait --text "Candidate master data" || true
$AB wait 1500
$AB screenshot /tmp/console-candidates.png || true
$AB snapshot 2>&1 | head -32
echo "--- source badges in view? ---"
$AB snapshot 2>&1 | grep -oE "(Checklist · manual|Checklist|Prospect link|Manual add)" | sort | uniq -c || true

echo; echo "--- detail dialog of first candidate ---"
$AB find role button click --name "Export CSV" 2>/dev/null >/dev/null || true # noop keeps refs stable
$AB find first "button[type='button']" 2>/dev/null >/dev/null || true
$AB eval "document.querySelectorAll('main .divide-y > button')[0]?.click()" || true
$AB wait 1200
$AB snapshot 2>&1 | grep -E "dialog|Farmed via|Contact|The opportunity" | head -8 || true
$AB find role button click --name "Close" 2>/dev/null || true

echo; echo "======== Console: Users & auth (online + kill switch) ========"
$AB find role button click --name "Users & auth" || true
$AB wait --text "Accounts" || true
$AB wait 1500
$AB screenshot /tmp/console-users.png || true
$AB snapshot 2>&1 | grep -E "Online now|Last online|online now|Log out" | head -8 || true

echo; echo "======== Console: Keys & access (idle kill switch) ========"
$AB find role button click --name "Keys & access" || true
$AB wait --text "Session kill switch" || true
$AB wait 1000
$AB find role button click --name "1 hour" || true
$AB find role button click --name "Save" || true
$AB wait --text "Kill switch armed" || true
$AB screenshot /tmp/console-keys.png || true
$AB snapshot 2>&1 | grep -E "Kill switch|Current" | head -4 || true
# restore 2 hours
$AB find role button click --name "2 hours" || true
$AB find role button click --name "Save" || true
$AB wait 800

echo; echo "======== Recruiter: checklist wizard phone field ========"
$AB open "$BASE/?c=$RANDOM" || true
$AB wait 1500
$AB cookies set rt_session "$DAVID" || true
$AB open "$BASE/?d=$RANDOM" || true
$AB wait --text "Checklists" || true
$AB wait 1500
$AB find role button click --name "New checklist" 2>/dev/null || $AB find text "New checklist" click || true
$AB wait --text "Candidate (optional)" || true
$AB wait 800
$AB screenshot /tmp/recruiter-wizard.png || true
$AB snapshot 2>&1 | grep -E "Candidate name|Candidate email|Candidate phone" | head -5 || true
$AB find role button click --name "Cancel" 2>/dev/null || true

echo; echo "======== errors ========"
$AB errors 2>&1 | head -5 || true
$AB close || true
kill $SERVER_PID 2>/dev/null; pkill -9 -u z -f "next-server" 2>/dev/null; pkill -9 -u z -f "next start" 2>/dev/null
sleep 1
echo "done"
