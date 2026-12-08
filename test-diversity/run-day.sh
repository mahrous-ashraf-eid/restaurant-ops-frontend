#!/bin/bash
# usage: run-day.sh <day> [--wipe]
D=$1
OFF=$(( (D-1) * 86400 ))
/tmp/fh/stop.sh >/dev/null 2>&1
/tmp/fh/start.sh $((D-1)) $2 | tail -1
cd /tmp/fh && LD_PRELOAD=/tmp/fh/shim/fakeshift.so FH_CLOCK_OFFSET=$OFF node harness.mjs $D 2>&1 | grep -v Experimental | tail -30
