// Runs the Phase 5 10-board real-time gate on its own, so no other test file shares the CPU.
// Usage: npm run test:perf
import { spawnSync } from 'node:child_process'

const result = spawnSync(
  'npx',
  [
    'vitest',
    'run',
    'apps/desktop/src/sim/simSessionCore.network.test.ts',
    '--disableConsoleIntercept',
  ],
  { stdio: 'inherit', shell: true, env: { ...process.env, CIRKU_PERF_GATE: '1' } },
)
process.exit(result.status ?? 1)
