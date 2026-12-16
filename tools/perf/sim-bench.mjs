// Node benchmark of the simulation worker core (SimSessionCore, Uno + PIR + DHT22 sketch).
// Bundles apps/desktop/src/sim/fixtures/simBench.ts with Vite (SSR build, minified like the
// release worker; Vite also resolves import.meta.glob in @cirku/parts), then runs it in fresh Node processes and prints sim time / wall time per run and the
// median. The output hash must be the same on every run and before/after an optimisation.
//
// Usage: node tools/perf/sim-bench.mjs [--runs 5] [--sim-ms 8000] [--warmup-ms 2000]
//        [--project apps/desktop/perf/world-fifty-parts.cirku] [--core fast|old] [--ab]
//        [--boards uno,nano,mega2560] [--no-minify] [--cpu-prof <dir>] [--json]
// --ab alternates the old path (stock avr8js loop, re-solve every time) and the optimised path run
// by run (same machine load for both) and prints both medians.
// Without --project it runs the 3-part Uno + PIR + DHT22 fixture (phase3-pir-dht22-uno.hex).
// With --project every board runs what the app runs for the world project: the Uno the perf sketch
// (perf-room-monitor-uno.hex, written by make-world-perf-project.mjs, compiled by the app), the
// Mega and the Nano the default Blink (blink-mega2560.hex, blink-nano.hex).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import os from 'node:os'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const args = process.argv.slice(2)
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : def
}
const flag = (name) => args.includes(`--${name}`)

// Child mode: run one benchmark from the bundle and print JSON.
if (flag('child')) {
  const mod = await import(pathToFileURL(opt('bundle')).href)
  const project = opt('project')
  const fx = (name) => readFileSync(join(root, 'packages/emulators/src/fixtures', name), 'utf8')
  // Same firmware as the app runs for the world project: the perf sketch on the Uno and the
  // default Blink on the Mega and the Nano (hexes taken from the app's build cache).
  const firmware = project
    ? {
        uno: { mcu: 'atmega328p', hex: fx('perf-room-monitor-uno.hex') },
        nano: { mcu: 'atmega328p', hex: fx('blink-nano.hex') },
        mega2560: { mcu: 'atmega2560', hex: fx('blink-mega2560.hex') },
      }
    : fx('phase3-pir-dht22-uno.hex')
  // --boards uno,nano: only run these board types (diagnostics).
  if (project && opt('boards')) {
    const keep = opt('boards').split(',')
    for (const k of Object.keys(firmware)) if (!keep.includes(k)) delete firmware[k]
  }
  const res = mod.runSimBench(firmware, {
    projectText: project ? readFileSync(resolve(project), 'utf8') : undefined,
    core: opt('core', 'fast') === 'old' ? { avrCore: 'avr8js', reuseSolve: false } : {},
    simMs: Number(opt('sim-ms', 8000)),
    warmupMs: Number(opt('warmup-ms', 2000)),
  })
  process.stdout.write(JSON.stringify(res))
  process.exit(0)
}

const runs = Number(opt('runs', 5))
const outDir = join(root, 'apps/desktop/perf/.bench')
mkdirSync(outDir, { recursive: true })
const bundle = join(outDir, 'sim-bench.mjs')

const { build } = await import('vite')
await build({
  configFile: false,
  root: join(root, 'apps/desktop'),
  logLevel: 'warn',
  assetsInclude: ['**/*.glb'],
  resolve: { alias: { '@': join(root, 'apps/desktop/src') } },
  ssr: { noExternal: true },
  build: {
    ssr: join(root, 'apps/desktop/src/sim/fixtures/simBench.ts'),
    outDir,
    emptyOutDir: false,
    minify: !flag('no-minify'),
    copyPublicDir: false,
    rollupOptions: { output: { format: 'esm', entryFileNames: 'sim-bench.mjs' } },
  },
})

const cpuProf = opt('cpu-prof')
// --ab: alternate the old and the optimised path run by run.
const cores = flag('ab') ? ['old', 'fast'] : [opt('core', 'fast')]

function runChild(core) {
  const nodeArgs = []
  if (cpuProf) nodeArgs.push('--cpu-prof', '--cpu-prof-dir', resolve(cpuProf))
  const out = execFileSync(
    process.execPath,
    [
      ...nodeArgs,
      fileURLToPath(import.meta.url),
      '--child',
      '--bundle',
      bundle,
      '--core',
      core,
      '--sim-ms',
      opt('sim-ms', '8000'),
      '--warmup-ms',
      opt('warmup-ms', '2000'),
      ...(opt('project') ? ['--project', resolve(opt('project'))] : []),
      ...(opt('boards') ? ['--boards', opt('boards')] : []),
    ],
    { encoding: 'utf8' },
  )
  return JSON.parse(out)
}

const byCore = Object.fromEntries(cores.map((c) => [c, []]))
for (let i = 0; i < runs; i++) {
  for (const core of cores) {
    const r = runChild(core)
    byCore[core].push(r)
    if (!flag('json')) {
      console.log(
        `run ${i + 1} [${core}]: ${r.ratio.toFixed(3)}x  (warm-up ${r.warmupRatio.toFixed(3)}x, ` +
          `${r.simMs} ms sim in ${r.wallMs.toFixed(0)} ms, hash ${r.outputHash}, ${r.serialBytes} B)`,
      )
    }
  }
}
const summary = { loadavg: os.loadavg()[0], cpus: os.cpus().length, cores: {} }
for (const core of cores) {
  const results = byCore[core]
  const sorted = results.map((r) => r.ratio).sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  const hashes = [...new Set(results.map((r) => r.outputHash))]
  summary.cores[core] = { median, min: sorted[0], max: sorted[sorted.length - 1], hashes, runs: results }
  if (!flag('json')) {
    console.log(
      `[${core}] median ${median.toFixed(3)}x (min ${sorted[0].toFixed(3)}, max ${sorted[sorted.length - 1].toFixed(3)})` +
        `  hash ${hashes.join(',')}${hashes.length > 1 ? '  (HASH MISMATCH)' : ''}`,
    )
  }
}
const allHashes = new Set(Object.values(summary.cores).flatMap((c) => c.hashes))
if (allHashes.size > 1) console.log('OUTPUT HASH DIFFERS between runs or cores')
if (flag('ab') && !flag('json')) {
  const s = summary.cores.fast.median / summary.cores.old.median
  console.log(`speed-up fast / old: ${s.toFixed(2)}x`)
}
if (flag('json')) console.log(JSON.stringify(summary))
writeFileSync(join(outDir, 'last.json'), JSON.stringify(summary, null, 2))
