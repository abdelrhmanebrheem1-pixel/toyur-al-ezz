#!/bin/bash
# usage: run_e2e.sh script.py
cd "$(dirname "$0")/../.."; mkdir -p /tmp/shots
PORT=8799 node --no-warnings tests/e2e/server.js > /tmp/server.log 2>&1 &
SP=$!
sleep 1.5
node --no-warnings tests/e2e/seed.mjs || { cat /tmp/server.log; kill $SP; exit 1; }
python3 "$1"
RC=$?
kill $SP 2>/dev/null
exit $RC
