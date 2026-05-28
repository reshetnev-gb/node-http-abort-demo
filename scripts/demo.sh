#!/bin/sh
set -eu

VERSION="${VERSION:-v3}"
DURATION="${DURATION:-60}"
CONNECTIONS="${CONNECTIONS:-100}"
TIMEOUT="${TIMEOUT:-5}"

STATIC_PID=""
COMPOSE_PID=""
CONTAINER_NAME="node-http-abort-demo-clinic-${VERSION}"
CLINIC_LOG=".clinic/${VERSION}-clinic.log"
LOAD_LOG=".clinic/${VERSION}-autocannon.log"

mkdir -p .clinic

cleanup() {
  trap '' EXIT INT TERM
  echo ""
  echo "[demo] cleanup..."
  docker stop "$CONTAINER_NAME" >/dev/null 2>&1 || true
  if [ -n "$COMPOSE_PID" ]; then
    wait "$COMPOSE_PID" 2>/dev/null || true
  fi
  if [ -n "$STATIC_PID" ]; then
    kill "$STATIC_PID" 2>/dev/null || true
    wait "$STATIC_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

echo "==========================================="
echo "  DEMO: $VERSION  (${CONNECTIONS} conn x ${DURATION}s, timeout ${TIMEOUT}s)"
echo "==========================================="

# 1. static on :3000
if lsof -i :3000 -sTCP:LISTEN -P >/dev/null 2>&1; then
  echo "[demo] http://localhost:3000/ already in use, reusing"
else
  echo "[demo] starting static server on http://localhost:3000/"
  echo "       \$ npx -y serve -l 3000 -s routes"
  npx -y serve -l 3000 -s routes >/dev/null 2>&1 &
  STATIC_PID=$!
  for _ in $(seq 1 30); do
    curl -fsS -m 1 http://localhost:3000/light.json -o /dev/null 2>/dev/null && break
    sleep 0.5
  done
fi

# 2. clinic doctor + ${VERSION}.js in Docker (background)
echo "[demo] launching clinic doctor for $VERSION in Docker..."
echo "       \$ docker-compose run --rm --service-ports app clinic doctor -- node src/${VERSION}.js"
APP_VERSION="$VERSION" docker-compose run --rm --service-ports --name "$CONTAINER_NAME" app sh scripts/run-clinic.sh > "$CLINIC_LOG" 2>&1 &
COMPOSE_PID=$!

# 3. wait for :4000
printf "[demo] waiting for %s on :4000" "$VERSION"
READY=0
for i in $(seq 1 90); do
  if curl -fsS -m 2 http://localhost:4000/route -o /dev/null 2>/dev/null; then
    printf " ready (%ss)\n" "$i"
    READY=1
    break
  fi
  printf "."
  sleep 1
done
if [ "$READY" -ne 1 ]; then
  echo ""
  echo "[demo] FAIL: $VERSION did not respond within 90s. Log: $CLINIC_LOG"
  exit 1
fi

# 4. autocannon load
echo ""
echo "--- autocannon: $VERSION  (timeout ${TIMEOUT}s) ---"
echo "\$ npx autocannon -c $CONNECTIONS -d $DURATION -t $TIMEOUT http://localhost:4000/route"
echo ""
npx autocannon -c "$CONNECTIONS" -d "$DURATION" -t "$TIMEOUT" http://localhost:4000/route 2>&1 | tee "$LOAD_LOG"
echo ""

# 5. stop clinic so it writes the HTML report
echo "[demo] stopping clinic, writing HTML report..."
docker stop "$CONTAINER_NAME" >/dev/null
wait "$COMPOSE_PID" 2>/dev/null || true
COMPOSE_PID=""

# 6. find, rename and open
REPORT=$(ls -t .clinic/[0-9]*.clinic-doctor.html 2>/dev/null | head -n1 || true)
VERSIONED=".clinic/${VERSION}-clinic-doctor.html"
if [ -n "$REPORT" ]; then
  cp "$REPORT" "$VERSIONED"
  echo ""
  echo "  report: file://$(pwd)/$VERSIONED"
  echo "  log:    file://$(pwd)/$LOAD_LOG"
  echo ""
  open "$VERSIONED" 2>/dev/null || true
else
  echo "[demo] report not found. clinic log: file://$(pwd)/$CLINIC_LOG"
fi
