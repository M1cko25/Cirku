// Writes a .cirku project with N placed parts for the step 1.8 frame-rate check.
// Usage: node tools/perf/make-perf-project.mjs [count=50] [out=apps/desktop/perf/fifty-parts.cirku]
// Deterministic: same ids, order and positions every run.
import { readdirSync, readFileSync, existsSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'

const count = Number(process.argv[2] ?? 50)
const out = process.argv[3] ?? 'apps/desktop/perf/fifty-parts.cirku'
const root = 'packages/parts/src'

const parts = []
for (const category of readdirSync(root).sort()) {
  const dir = join(root, category)
  if (!statSync(dir).isDirectory()) continue
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name, 'part.json')
    if (entry.isDirectory() && existsSync(file)) parts.push(JSON.parse(readFileSync(file, 'utf8')))
  }
}
parts.sort((a, b) => a.id.localeCompare(b.id))

const cols = 10
const spacing = 0.08 // metres
const now = '2026-12-15T00:00:00.000Z'
const hex = (n) => n.toString(16).padStart(12, '0')
const instances = Array.from({ length: count }, (_, i) => {
  const def = parts[i % parts.length]
  const col = i % cols
  const row = Math.floor(i / cols)
  return {
    id: `00000000-0000-4000-8000-${hex(i + 1)}`,
    partId: def.id,
    name: `${def.name.split(' (')[0]} ${Math.floor(i / parts.length) + 1}`,
    transform: {
      position: [(col - (cols - 1) / 2) * spacing, 0, (row - (Math.ceil(count / cols) - 1) / 2) * spacing],
      rotation: [0, 0, 0, 1],
      scale: 1,
    },
    properties: {},
    pinLabels: {},
  }
})

const project = {
  schemaVersion: 1,
  id: '00000000-0000-4000-8000-0000000000aa',
  name: `Perf check (${count} parts)`,
  createdAt: now,
  updatedAt: now,
  parts: instances,
  devices: [],
  wires: [],
  scene: {
    camera: { preset: 'orbit', position: [0.55, 0.5, 0.55], target: [0, 0, 0] },
    gridSnapM: 0.005,
  },
  environment: { temperatureC: 25, humidityPct: 50, lightLux: 300 },
  files: [],
}

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify(project, null, 2) + '\n')
console.log(`wrote ${out}: ${count} parts from ${parts.length} part types`)
