#!/bin/sh
set -eu

VERSION="${APP_VERSION:-v1}"
PORT_VAL="${PORT:-4000}"

# Pre-opt-out clinic's anonymous metrics prompt (insight module). Without this,
# clinic hangs/fails on the interactive prompt in non-TTY containers.
mkdir -p /root/.config/insight-nodejs
cat > /root/.config/insight-nodejs/insight-clinic.json <<EOF
{"optOut": true, "clientId": "node-http-abort-demo"}
EOF

echo "[run-clinic] profiling src/${VERSION}.js on port ${PORT_VAL}"

exec clinic doctor \
  --open=false \
  --dest /app/.clinic \
  -- node "src/${VERSION}.js"
