// Node benchmark of the simulation worker core (SimSessionCore). Bundles
// apps/desktop/src/sim/fixtures/simBench.ts with Vite (SSR build, minified like the release
// worker; Vite also resolves import.meta.glob in @cirku/parts), runs it in fresh Node processes and
// prints sim time / wall time per run and the median, plus a hash of all serial output (must not
// change between runs or variants).
//
// Usage: node tools/perf/sim-bench.mjs [--runs 5] [--sim-ms 8000] [--warmup-ms 2000]
//        [--project apps/desktop/perf/world-fifty-parts.cirku] [--boards uno,nano,mega2560]
//        [--ab | --baseline <checkout>] [--core fast|old] [--no-minify] [--cpu-prof <dir>] [--json]
//        [--digest]
// --digest prints digests of whole-snapshot runs (see goldenDigests) per variant instead of timing.
//
// Without --project it runs the 3-part Uno + PIR + DHT22 fixture (phase3-pir-dht22-uno.hex).
// With --project every board runs what the app runs for the world project: the Uno the perf sketch
// (perf-room-monitor-uno.hex, written by make-world-perf-project.mjs, compiled by the app), the
// Mega and the Nano the default Blink (blink-mega2560.hex, blink-nano.hex).
//
// Comparisons alternate run by run so both sides see the same machine load:
//   --ab                 old path (stock avr8js loop, re-solve every time) vs optimised path, same code
//   --baseline <dir>     another checkout (e.g. `git worktree add --detach ../base origin/main`) vs
//                        this one; this checkout's two bench files are copied into it.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
  if (flag('digest')) {
    const hex = {
      uno: fx('phase3-pir-dht22-uno.hex'),
      nano: fx('blink-nano.hex'),
      mega: fx('blink-mega2560.hex'),
    }
    process.stdout.write(JSON.stringify(mod.goldenDigests(hex)))
    process.exit(0)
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

/** Resolve `@cirku/<pkg>[/sub]` through `<src>/packages/<pkg>/package.json` exports. */
function cirkuResolver(src) {
  return {
    name: 'cirku-packages',
    enforce: 'pre',
    resolveId(id) {
      const m = /^@cirku\/([^/]+)(\/.*)?$/.exec(id)
      if (!m) return null
      const dir = join(src, 'packages', m[1])
      const exports = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).exports
      const target = exports[m[2] ? `.${m[2]}` : '.']
      return target ? join(dir, target) : null
    },
  }
}

async function bundleFrom(src, name) {
  const fixtures = join(src, 'apps/desktop/src/sim/fixtures')
  for (const file of ['simBench.ts', 'pirDht22.ts']) {
    // A baseline checkout gets this checkout's bench files (refreshed every time).
    if (src !== root || !existsSync(join(fixtures, file))) {
      mkdirSync(fixtures, { recursive: true })
      copyFileSync(join(root, 'apps/desktop/src/sim/fixtures', file), join(fixtures, file))
    }
  }
  const { build } = await import('vite')
  await build({
    configFile: false,
    root: join(src, 'apps/desktop'),
    logLevel: 'warn',
    assetsInclude: ['**/*.glb'],
    plugins: [cirkuResolver(src)],
    resolve: { alias: { '@': join(src, 'apps/desktop/src') } },
    ssr: { noExternal: true },
    build: {
      ssr: join(fixtures, 'simBench.ts'),
      outDir,
      emptyOutDir: false,
      minify: !flag('no-minify'),
      copyPublicDir: false,
      rollupOptions: { output: { format: 'esm', entryFileNames: `${name}.mjs` } },
    },
  })
  return join(outDir, `${name}.mjs`)
}

/** What to compare: name, bundle and core path, run alternately. */
const variants = []
const baseline = opt('baseline')
if (baseline) {
  variants.push({ name: 'baseline', bundle: await bundleFrom(resolve(baseline), 'sim-bench-base') })
  variants.push({ name: 'branch', bundle: await bundleFrom(root, 'sim-bench') })
} else {
  const bundle = await bundleFrom(root, 'sim-bench')
  if (flag('ab')) variants.push({ name: 'old', bundle, core: 'old' }, { name: 'fast', bundle })
  else variants.push({ name: opt('core', 'fast'), bundle, core: opt('core', 'fast') })
}

const cpuProf = opt('cpu-prof')

// --digest: print whole-snapshot digests per variant (identical outputs check) and stop.
if (flag('digest')) {
  for (const v of variants) {
    const out = execFileSync(
      process.execPath,
      [fileURLToPath(import.meta.url), '--child', '--digest', '--bundle', v.bundle],
      { encoding: 'utf8' },
    )
    console.log(`[${v.name}] ${out}`)
  }
  process.exit(0)
}

function runChild(v) {
  const nodeArgs = []
  if (cpuProf) nodeArgs.push('--cpu-prof', '--cpu-prof-dir', resolve(cpuProf))
  const out = execFileSync(
    process.execPath,
    [
      ...nodeArgs,
      fileURLToPath(import.meta.url),
      '--child',
      '--bundle',
      v.bundle,
      '--core',
      v.core ?? 'fast',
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

const byName = Object.fromEntries(variants.map((v) => [v.name, []]))
for (let i = 0; i < runs; i++) {
  for (const v of variants) {
    const r = runChild(v)
    byName[v.name].push(r)
    if (!flag('json')) {
      console.log(
        `run ${i + 1} [${v.name}]: ${r.ratio.toFixed(3)}x  (warm-up ${r.warmupRatio.toFixed(3)}x, ` +
          `${r.simMs} ms sim in ${r.wallMs.toFixed(0)} ms, hash ${r.outputHash}, ${r.serialBytes} B)`,
      )
    }
  }
}
const summary = { loadavg: os.loadavg()[0], cpus: os.cpus().length, variants: {} }
for (const v of variants) {
  const results = byName[v.name]
  const sorted = results.map((r) => r.ratio).sort((a, b) => a - b)
  const median = sorted[Math.floor(sorted.length / 2)]
  const hashes = [...new Set(results.map((r) => r.outputHash))]
  summary.variants[v.name] = {
    median,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    hashes,
    runs: results,
  }
  if (!flag('json')) {
    console.log(
      `[${v.name}] median ${median.toFixed(3)}x (min ${sorted[0].toFixed(3)}, ` +
        `max ${sorted[sorted.length - 1].toFixed(3)})  hash ${hashes.join(',')}`,
    )
  }
}
const allHashes = new Set(Object.values(summary.variants).flatMap((c) => c.hashes))
if (allHashes.size > 1) console.log('OUTPUT HASH DIFFERS between runs or variants')
if (variants.length === 2 && !flag('json')) {
  const [a, b] = variants.map((v) => summary.variants[v.name].median)
  console.log(`speed-up ${variants[1].name} / ${variants[0].name}: ${(b / a).toFixed(2)}x`)
}
if (flag('json')) console.log(JSON.stringify(summary))
writeFileSync(join(outDir, 'last.json'), JSON.stringify(summary, null, 2))
