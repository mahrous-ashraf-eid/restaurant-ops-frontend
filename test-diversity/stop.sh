#!/bin/bash
for p in 4600 4601 4602 4603 4604 4605 4606; do
  for pid in $(ss -ltnp 2>/dev/null | awk -v P=":$p" '$4 ~ P"$"' | grep -o 'pid=[0-9]*' | cut -d= -f2 | sort -u); do
    kill -9 "$pid" 2>/dev/null
  done
done
rm -f /tmp/fh/launcher.pid
sleep 1
up=0; for p in 4600 4601 4602 4603 4604 4605 4606; do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 1 http://127.0.0.1:$p/api/health || true); [ "$c" = "200" ] && up=1; done
[ $up = 0 ] && echo stopped || echo STILL-UP
