import { mkdir, writeFile, stat } from 'node:fs/promises'
import { join } from 'node:path'

const TARGETS = [
  { name: 'light', targetMB: 0.5 },
  { name: 'medium', targetMB: 2.5 },
  { name: 'heavy', targetMB: 7.5 },
]

const OUT_DIR = 'routes'

function makePoint(i) {
  return {
    lat: 55 + Math.sin(i / 1000) * 0.5,
    lon: 37 + Math.cos(i / 1000) * 0.5,
    t: 1_700_000_000_000 + i * 1000,
    speed: 10 + (i % 30),
    heading: i % 360,
    accuracy: 3 + (i % 5),
    alt: 140 + (i % 50),
    tag: `route-point-${i.toString(36)}`,
  }
}

async function generateOne({ name, targetMB }) {
  const targetBytes = targetMB * 1024 * 1024
  const sampleSize = Buffer.byteLength(JSON.stringify(makePoint(0))) + 1
  const estimatedCount = Math.ceil(targetBytes / sampleSize)

  const points = new Array(estimatedCount)
  for (let i = 0; i < estimatedCount; i++) points[i] = makePoint(i)

  const path = join(OUT_DIR, `${name}.json`)
  await writeFile(path, JSON.stringify(points))
  const { size } = await stat(path)
  console.log(
    `  ${name.padEnd(6)} ${(size / 1024 / 1024).toFixed(2)} MB  (${estimatedCount} points)`,
  )
}

await mkdir(OUT_DIR, { recursive: true })
console.log('Generating route files:')
for (const t of TARGETS) await generateOne(t)
console.log('Done.')
