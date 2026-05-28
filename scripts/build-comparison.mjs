import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const CLINIC_DIR = '.clinic'
const VERSIONS = [
  { id: 'v1', label: 'v1', color: '#F97316' },
  { id: 'v2', label: 'v2', color: '#6366F1' },
  { id: 'v3', label: 'v3', color: '#10B981' },
]

function extractProcessStat(html) {
  const anchor = html.indexOf('"processStat":')
  if (anchor === -1) throw new Error('processStat anchor not found')
  const start = html.indexOf('[', anchor)
  if (start === -1) throw new Error('processStat array start not found')

  let depth = 0
  let inString = false
  let escape = false
  for (let i = start; i < html.length; i++) {
    const c = html[i]
    if (escape) {
      escape = false
      continue
    }
    if (inString) {
      if (c === '\\') escape = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '[') depth++
    else if (c === ']') {
      depth--
      if (depth === 0) return JSON.parse(html.slice(start, i + 1))
    }
  }
  throw new Error('processStat array not closed')
}

function buildSeries(records) {
  const t0 = records[0].timestamp
  const t = new Array(records.length)
  const cpu = new Array(records.length)
  const heap = new Array(records.length)
  const delay = new Array(records.length)
  const handles = new Array(records.length)
  for (let i = 0; i < records.length; i++) {
    const r = records[i]
    t[i] = +((r.timestamp - t0) / 1000).toFixed(3)
    cpu[i] = +(r.cpu * 100).toFixed(2)
    heap[i] = +(r.memory.heapUsed / 1024 / 1024).toFixed(2)
    delay[i] = +r.delay.toFixed(2)
    handles[i] = r.handles
  }
  return { t, cpu, heap, delay, handles }
}

function splitRow(line) {
  return line
    .split('│')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

function parseAutocannon(text) {
  const lines = text.split('\n')
  const latencyLine = lines.find((l) => l.includes('│ Latency'))
  const reqSecLine = lines.find((l) => l.includes('│ Req/Sec'))
  const bytesLine = lines.find((l) => l.includes('│ Bytes/Sec'))
  const totalLine = lines.find((l) => /\d+k? requests in/.test(l))
  const respLine = lines.find((l) => /\d+ 2xx responses/.test(l))
  const errLine = lines.find((l) => /\d+ errors? \(/.test(l))

  // Latency columns: Stat, 2.5%, 50%, 97.5%, 99%, Avg, Stdev, Max
  const lat = splitRow(latencyLine)
  // Req/Sec columns:  Stat, 1%, 2.5%, 50%, 97.5%, Avg, Stdev, Min
  const rps = splitRow(reqSecLine)
  const bps = splitRow(bytesLine)

  const totalMatch = totalLine?.match(/^(\S+) requests in ([\d.]+)s, ([\d.]+ \w+) read/)
  const respMatch = respLine?.match(/^(\d+) 2xx responses, (\d+) non 2xx responses/)
  const errMatch = errLine?.match(/^(\d+) errors \((\d+) timeouts\)/)

  return {
    latency: {
      p2_5: lat[1],
      p50: lat[2],
      p97_5: lat[3],
      p99: lat[4],
      avg: lat[5],
      stdev: lat[6],
      max: lat[7],
    },
    reqSec: {
      p50: rps[3],
      p97_5: rps[4],
      avg: rps[5],
      stdev: rps[6],
    },
    bytesSec: {
      avg: bps[5],
    },
    totals: {
      requests: totalMatch?.[1] ?? '—',
      duration: totalMatch?.[2] ?? '—',
      bytesRead: totalMatch?.[3] ?? '—',
      ok: respMatch?.[1] ?? '—',
      nonOk: respMatch?.[2] ?? '—',
      errors: errMatch?.[1] ?? '0',
      timeouts: errMatch?.[2] ?? '0',
    },
  }
}

async function loadVersion(v) {
  const htmlPath = join(CLINIC_DIR, `${v.id}-clinic-doctor.html`)
  const logPath = join(CLINIC_DIR, `${v.id}-autocannon.log`)
  const [html, log] = await Promise.all([
    readFile(htmlPath, 'utf8'),
    readFile(logPath, 'utf8'),
  ])
  const records = extractProcessStat(html)
  const series = buildSeries(records)
  const summary = parseAutocannon(log)
  return { ...v, series, summary, points: records.length }
}

function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function renderTable(versions) {
  const rows = [
    ['2xx responses', (v) => v.summary.totals.ok],
    ['Read', (v) => v.summary.totals.bytesRead],
    ['Timeout errors', (v) => v.summary.totals.timeouts],
    ['Latency p99', (v) => v.summary.latency.p99],
  ]

  const headerCells = versions
    .map(
      (v) =>
        `<th style="color:${v.color}">${escapeHtml(v.label)}</th>`,
    )
    .join('')
  const bodyRows = rows
    .map(([label, fn]) => {
      const cells = versions
        .map((v) => `<td>${escapeHtml(String(fn(v)))}</td>`)
        .join('')
      return `<tr><th class="row-label">${label}</th>${cells}</tr>`
    })
    .join('\n')

  return `<table class="summary">
    <thead><tr><th class="row-label">Metric</th>${headerCells}</tr></thead>
    <tbody>${bodyRows}</tbody>
  </table>`
}

function renderPage(versions) {
  const tracesFor = (metric, hoverFmt) =>
    versions.map((v) => ({
      x: v.series.t,
      y: v.series[metric],
      type: 'scatter',
      mode: 'lines',
      name: v.label,
      line: { color: v.color, width: 1.6 },
      hovertemplate: `${hoverFmt}<extra></extra>`,
    }))

  const charts = [
    { id: 'chart-cpu', title: 'CPU usage, %', yTitle: 'CPU, %', metric: 'cpu', hoverFmt: '%{y:.2f}%' },
    { id: 'chart-heap', title: 'Heap Used, MB', yTitle: 'Heap, MB', metric: 'heap', hoverFmt: '%{y:.2f} MB' },
    { id: 'chart-delay', title: 'Event Loop Delay, ms', yTitle: 'Delay, ms', metric: 'delay', hoverFmt: '%{y:.2f} ms' },
    { id: 'chart-handles', title: 'Active Handles', yTitle: 'Handles', metric: 'handles', hoverFmt: '%{y}' },
  ]

  const chartConfigs = charts.map((c) => ({
    id: c.id,
    title: c.title,
    yTitle: c.yTitle,
    data: tracesFor(c.metric, c.hoverFmt),
  }))

  const legendChips = versions
    .map(
      (v) =>
        `<span class="chip"><span class="dot" style="background:${v.color}"></span>${escapeHtml(v.label)}</span>`,
    )
    .join('')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>v1 / v2 / v3 — clinic-doctor overlay</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<script src="https://cdn.plot.ly/plotly-2.35.2.min.js" charset="utf-8"></script>
<style>
  :root {
    --bg: #EBEBED;
    --plot-bg: #E3E4E6;
    --panel: #FFFFFF;
    --text: #2A2D34;
    --muted: #6A6E76;
    --border: #C9CACD;
    --grid: #D5D6D8;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: var(--bg); color: var(--text); font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  .wrap { max-width: 1320px; margin: 0 auto; padding: 28px 32px 56px; }
  header { display: flex; justify-content: space-between; align-items: flex-end; flex-wrap: wrap; gap: 16px; margin-bottom: 22px; }
  h1 { margin: 0 0 6px; font-size: 22px; font-weight: 600; letter-spacing: -0.01em; }
  .sub { color: var(--muted); font-size: 13px; }
  .legend { display: flex; flex-wrap: wrap; gap: 8px; margin: 12px 0 0; }
  .chip { display: inline-flex; align-items: center; gap: 8px; background: rgba(255,255,255,0.65); border: 1px solid var(--border); padding: 5px 12px; border-radius: 999px; font-weight: 500; font-size: 13px; }
  .dot { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
  nav.tabs { display: flex; gap: 2px; margin: 0 0 22px; border-bottom: 1px solid var(--border); }
  nav.tabs button { appearance: none; background: transparent; border: 0; padding: 9px 18px; font: inherit; font-weight: 500; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -1px; }
  nav.tabs button:hover { color: var(--text); }
  nav.tabs button.active { color: var(--text); border-bottom-color: var(--text); }
  [data-panel] { display: none; }
  [data-panel].active { display: block; }
  .charts-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 28px 36px; }
  @media (max-width: 900px) { .charts-grid { grid-template-columns: 1fr; } }
  section.chart-cell { background: transparent; padding: 0; margin: 0; }
  section.chart-cell h2 { margin: 0 0 8px; font-size: 14px; font-weight: 500; color: var(--text); }
  .chart { width: 100%; height: 300px; }
  .summary-panel { background: var(--panel); border: 1px solid var(--border); border-radius: 4px; padding: 18px 22px; }
  .summary-panel h2 { margin: 0 0 14px; font-size: 14px; font-weight: 500; color: var(--text); }
  table.summary { border-collapse: collapse; width: 100%; font-variant-numeric: tabular-nums; }
  table.summary th, table.summary td { text-align: left; padding: 8px 12px; border-bottom: 1px solid var(--border); }
  table.summary thead th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 600; border-bottom: 2px solid var(--border); }
  table.summary tbody th.row-label { font-weight: 500; color: var(--muted); width: 30%; }
  table.summary tbody td { font-weight: 500; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div>
      <h1>v1 / v2 / v3 — clinic-doctor overlay</h1>
      <div class="legend">${legendChips}</div>
    </div>
  </header>

  <nav class="tabs" role="tablist">
    <button type="button" data-tab="summary" class="active" role="tab">autocannon summary</button>
    <button type="button" data-tab="graphs" role="tab">Charts</button>
  </nav>

  <div data-panel="summary" class="active" role="tabpanel">
    <section class="summary-panel">
      <h2>autocannon summary (60s, 100 connections)</h2>
      ${renderTable(versions)}
    </section>
  </div>

  <div data-panel="graphs" role="tabpanel">
    <div class="charts-grid">
      ${chartConfigs
        .map(
          (c) => `<section class="chart-cell">
        <h2>${c.title}</h2>
        <div id="${c.id}" class="chart"></div>
      </section>`,
        )
        .join('\n      ')}
    </div>
  </div>

</div>

<script>
  const CHARTS = ${JSON.stringify(chartConfigs)};
  const baseLayout = (yTitle) => ({
    margin: { l: 48, r: 12, t: 8, b: 28 },
    xaxis: {
      gridcolor: '#D5D6D8',
      zerolinecolor: '#D5D6D8',
      linecolor: '#D5D6D8',
      tickfont: { size: 11, color: '#404040' },
      ticksuffix: 's',
    },
    yaxis: {
      gridcolor: '#D5D6D8',
      zerolinecolor: '#D5D6D8',
      linecolor: '#D5D6D8',
      tickfont: { size: 11, color: '#404040' },
      rangemode: 'tozero',
    },
    showlegend: false,
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: '#E3E4E6',
    font: { family: 'inherit', size: 11, color: '#2A2D34' },
    hovermode: 'x unified',
    hoverlabel: { bgcolor: '#FFFFFF', bordercolor: '#C9CACD', font: { color: '#2A2D34', size: 12, family: 'inherit' } },
  });
  const config = { responsive: true, displaylogo: false, modeBarButtonsToRemove: ['lasso2d', 'select2d'] };
  let chartsInited = false;
  function initCharts() {
    if (chartsInited) return;
    chartsInited = true;
    for (const c of CHARTS) Plotly.newPlot(c.id, c.data, baseLayout(c.yTitle), config);
  }
  function resizeCharts() {
    if (!chartsInited) return;
    for (const c of CHARTS) Plotly.Plots.resize(c.id);
  }
  function activateTab(name) {
    for (const btn of document.querySelectorAll('[data-tab]')) btn.classList.toggle('active', btn.dataset.tab === name);
    for (const panel of document.querySelectorAll('[data-panel]')) panel.classList.toggle('active', panel.dataset.panel === name);
    if (name === 'graphs') {
      initCharts();
      requestAnimationFrame(resizeCharts);
    }
  }
  for (const btn of document.querySelectorAll('[data-tab]')) {
    btn.addEventListener('click', () => activateTab(btn.dataset.tab));
  }
  window.addEventListener('resize', () => {
    if (document.querySelector('[data-panel="graphs"]').classList.contains('active')) resizeCharts();
  });
</script>
</body>
</html>
`
}

console.log('Building comparison page...')
const versions = []
for (const v of VERSIONS) {
  const loaded = await loadVersion(v)
  console.log(`  ${loaded.id}: ${loaded.points} points, latency avg ${loaded.summary.latency.avg}`)
  versions.push(loaded)
}

const outPath = join(CLINIC_DIR, 'comparison.html')
const html = renderPage(versions)
await writeFile(outPath, html)
console.log(`Wrote ${outPath} (${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`)
