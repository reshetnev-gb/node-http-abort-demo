#!/bin/sh
set -u

echo "[reset] stopping clinic containers..."
for v in v1 v2 v3; do
  docker stop "node-http-abort-demo-clinic-${v}" >/dev/null 2>&1 || true
  docker rm   "node-http-abort-demo-clinic-${v}" >/dev/null 2>&1 || true
done

echo "[reset] freeing ports :3000 and :4000..."
PIDS=$(lsof -ti :3000 -ti :4000 2>/dev/null || true)
if [ -n "$PIDS" ]; then
  echo "$PIDS" | xargs kill 2>/dev/null || true
  sleep 1
  PIDS=$(lsof -ti :3000 -ti :4000 2>/dev/null || true)
  [ -n "$PIDS" ] && echo "$PIDS" | xargs kill -9 2>/dev/null || true
fi

echo "[reset] done"
