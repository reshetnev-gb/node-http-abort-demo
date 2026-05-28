# node-http-abort-demo

A small benchmark that shows how an Express-style HTTP handler in Node.js keeps doing work after the client has already disconnected — and how `AbortController` changes the picture.

Three versions of the same `/route` endpoint:

- **`v1`** — baseline. No cancellation. The handler always runs to completion, even if the client is gone.
- **`v2`** — `AbortController` per request, `signal` passed into `fetch`, three checkpoints between `await`s.
- **`v3`** — a fallback for codebases that cannot pass `AbortSignal` through their HTTP client: a boolean flag with the same checkpoints, but no cancellation of the in-flight `fetch`.

Each version is hit with the same `autocannon` load and profiled with `clinic doctor`.

## Inspect pre-built results

The `.clinic/` directory ships with the actual reports from the run reflected in the table below — no Docker, no Node, no setup required. Open the HTML files locally:

- `.clinic/v1-clinic-doctor.html` — baseline, Event Loop Delay ~120 ms, Active Handles grow without bound
- `.clinic/v2-clinic-doctor.html` — with `AbortController`, Event Loop Delay ~30 ms, Active Handles stable around 180
- `.clinic/v3-clinic-doctor.html` — boolean-flag fallback, in between
- `.clinic/comparison.html` — overlay of all three (CPU, Heap, Event Loop Delay, Active Handles)
- `.clinic/v{1,2,3}-autocannon.log` — raw `autocannon` output (latency histogram, RPS, totals)

To produce a fresh comparison overlay from your own runs:

```bash
npm run build:comparison
```

## Quick start

You need Docker, Node.js 22+ (for the optional local mode), and a free port `4000` / `3000`.

```bash
# 1. Generate fixture JSONs (light 0.5MB, medium 3.5MB, heavy 10MB)
npm run gen:routes

# 2. Run any version end-to-end:
#    - spins up a static server with the fixtures on :3000
#    - launches clinic doctor + the chosen server in Docker on :4000
#    - runs autocannon (100 connections, 60s, 5s timeout)
#    - writes a Clinic.js HTML report
npm run demo:v1
npm run demo:v2
npm run demo:v3

# 3. Compare runs side by side (overlay of Event Loop Delay and Active Handles)
npm run build:comparison

# Reset all generated artifacts
npm run demo:reset
```

## Bench setup

- Container: `node:22-slim`, `2` CPU, `4 GB` RAM (see `docker-compose.yml`)
- Load: `autocannon -c 100 -d 60 -t 5`
- Pattern of requests: `light, light, medium, heavy, light, light` — every 6th request is heavy (10 MB JSON), every 3rd is medium (3.5 MB). This skew is deliberate; it reproduces a queue where one heavy request slows down its neighbours.
- Each version is run once, on a developer laptop. Numbers are illustrative, not peer-reviewed: there are no error bars and no confidence intervals. The point is the **direction** of the effect, not the exact magnitude.

## Results

| Metric          | v1 (no cancel) | v2 (AbortController) | v3 (boolean flag) |
|-----------------|----------------|----------------------|-------------------|
| 2xx responses   | 1833           | **3540**             | 2459              |
| Timeout errors  | 677            | 659                  | **466**           |
| Read            | 1.61 GB        | **4.29 GB**          | 2.95 GB           |
| Latency p50     | 1293 ms        | **421 ms**           | 907 ms            |
| Latency p99     | 4803 ms        | **2266 ms**          | 4445 ms           |
| Req/Sec avg     | 30.65          | **59.09**            | 41                |

The 4.29 GB read in v2 is not "we wasted more bandwidth" — it is successful traffic. The server delivers more live responses because less of its budget is spent on work no one is waiting for.

## Known caveats

- **One run per version, no warmup.** Adequate to show direction, not magnitude. Re-run locally with `--warmup` and 10 iterations for a stricter comparison.
- **`Promise.race(fetch, timeoutPromise)` leaks the timer.** When `fetch` wins the race, the `setTimeout` is not cleared. This is a separate bug that adds noise on top of the abandoned-request effect — but does not change the direction of the result. A more correct version would use `AbortSignal.timeout(4000)` or call `clearTimeout` in `.finally`.
- **`AbortController` is cooperative.** It does not preempt synchronous CPU work like `JSON.parse` of a 10 MB string. The gain in v2 comes mostly from not draining the upstream response body, not from "cancelling CPU work".
- **Fastify and Hono expose `request.signal` natively.** This demo is about the Express case, where you wire `AbortController` by hand.

## Layout

```
src/
  v1.js   # baseline, no cancellation
  v2.js   # AbortController, signal passed into fetch, checkpoints
  v3.js   # boolean flag fallback, no signal in fetch
routes/
  light.json    # 0.5 MB
  medium.json   # 3.5 MB
  heavy.json    # 10 MB
scripts/
  demo.sh             # run one version end-to-end (clinic + autocannon)
  demo-reset.sh       # clean up artifacts
  run-clinic.sh       # entrypoint used inside the container
  build-comparison.mjs # overlay three Clinic.js reports into one HTML
  generate-routes.mjs # produce the fixture JSONs
.clinic/
  v1-clinic-doctor.html   # baseline profile (open in a browser)
  v2-clinic-doctor.html   # AbortController profile
  v3-clinic-doctor.html   # boolean flag profile
  comparison.html         # overlay of all three
  v{1,2,3}-autocannon.log # raw autocannon output
Dockerfile
docker-compose.yml
package.json
```

## License

MIT
