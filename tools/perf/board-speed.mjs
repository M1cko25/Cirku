// Headless speed benchmark per board kind on the Phase 5 demo project (step 6.0).
// Usage: node tools/perf/board-speed.mjs [--sim-ms 4000] [--warmup-ms 1500] [--runs 1]
// Prints "BOARDSPEED <scene> <ratio>x ..." lines (uno, esp32, demo). Run it alone on the machine.
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d)
const runs = Number(opt('runs', 1))
for (let i = 0; i < runs; i++) {
  const r = spawnSync(
    'npx',
    ['vitest', 'run', 'apps/desktop/src/sim/boardSpeed.perf.test.ts', '--disableConsoleIntercept'],
    {
      shell: true,
      encoding: 'utf8',
      env: {
        ...process.env,
        CIRKU_BOARD_SPEED: '1',
        CIRKU_SIM_MS: opt('sim-ms', '4000'),
        CIRKU_WARMUP_MS: opt('warmup-ms', '1500'),
      },
    },
  )
  const out = `${r.stdout}${r.stderr}`
  for (const line of out.split('\n')) if (line.includes('BOARDSPEED')) console.log(line.trim())
  if (r.status !== 0) {
    console.log(out.slice(-3000))
    process.exit(r.status ?? 1)
  }
}
