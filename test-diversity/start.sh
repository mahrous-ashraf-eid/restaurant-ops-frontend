#!/bin/bash
# usage: start.sh <days-offset> [--wipe]
set -e
ROOT=/tmp/fh/r14/demo-suite
cd "$ROOT"
if [ "$2" = "--wipe" ]; then rm -rf data logs; fi
mkdir -p logs
export FH_NO_NATIVE=1
export FH_CLOCK_OFFSET=$(( ${1:-0} * 86400 ))
export LD_PRELOAD=/tmp/fh/shim/fakeshift.so
setsid nohup node launcher.cjs > /tmp/launcher.log 2>&1 &
echo $! > /tmp/fh/launcher.pid
for i in $(seq 1 60); do
  ok=1
  for p in 4600 4601 4602 4603 4604 4605 4606; do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:$p/api/health || true)
    [ "$code" = "200" ] || ok=0
  done
  if [ $ok = 1 ]; then echo "all apps up after ${i}s (offset ${1:-0}d)"; exit 0; fi
  sleep 1
done
echo "TIMEOUT waiting for apps"; tail -20 /tmp/launcher.log; exit 1
