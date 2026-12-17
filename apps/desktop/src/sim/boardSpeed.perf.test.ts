// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { parseProject } from '@cirku/project-format'
import { describe, it } from 'vitest'
import { projectSessionConfig, type BoardFirmware } from './fixtures/simBench'
import { SimSessionCore } from './simSessionCore'

/*
 * Headless speed benchmark per board kind (step 6.0). Skipped unless CIRKU_BOARD_SPEED=1; run it
 * with `node tools/perf/board-speed.mjs [--sim-ms 4000]`. Each scene is the Phase 5 demo project
 * with only some boards kept (the rest of the project stays, so wires and parts are the same):
 * `uno` (Uno + sensor wiring), `esp32` (gateway busy loop), `demo` (all four boards).
 * Prints sim time / wall time and a hash of all serial output (must not change with speed-ups).
 */
const __dirname = dirname(fileURLToPath(import.meta.url))
const FIXTURES = join(__dirname, '../../../../packages/emulators/src/fixtures')
const DEMO = join(__dirname, '../../perf/phase5-demo.cirku')
const run = process.env.CIRKU_BOARD_SPEED === '1'
const SIM_MS = Number(process.env.CIRKU_SIM_MS ?? 4000)
const WARMUP_MS = Number(process.env.CIRKU_WARMUP_MS ?? 1500)

const bin = (p: string) => new Uint8Array(readFileSync(join(FIXTURES, p)))
const text = readFileSync(DEMO, 'utf8')
const parsed = parseProject(text)
if (!parsed.ok) throw new Error(parsed.error)
const piMain = parsed.project.files.find((f) => f.path === 'pi-1/main.py')!.content

const ALL = {
  uno: { mcu: 'atmega328p', hex: readFileSync(join(FIXTURES, 'gate/uno-sensor.hex'), 'utf8') },
  esp32_devkit_v1: { mcu: 'esp32-hal', hex: '', wasm: bin('gate/esp32-gateway.wasm') },
  pico: { mcu: 'rp2040', hex: '', uf2: bin('gate/pico-sensor.uf2') },
  pi4b: { mcu: 'pi', hex: '', python: piMain },
} as unknown as BoardFirmware

const SCENES: Record<string, string[]> = {
  uno: ['uno'],
  esp32: ['esp32_devkit_v1'],
  pico: ['pico'],
  pi: ['pi4b'],
  'uno+esp32': ['uno', 'esp32_devkit_v1'],
  demo: ['uno', 'esp32_devkit_v1', 'pico', 'pi4b'],
}

function fnv(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h
}

describe.runIf(run)('board speed (Phase 5 demo)', () => {
  for (const [name, kinds] of Object.entries(SCENES)) {
    it(
      name,
      () => {
        const firmware = Object.fromEntries(
          kinds.map((k) => [k, (ALL as never)[k]]),
        ) as BoardFirmware
        const core = new SimSessionCore(projectSessionConfig(text, firmware, 1), {
          guestLauncher: createNodeGuestLauncher(),
        })
        let h = 0x811c9dc5
        let bytes = 0
        const step = (ms: number) => {
          for (let done = 0; done < ms; done += 16) {
            core.stepSlices(Math.min(16, ms - done))
            for (const u of core.takeSnapshot().uart) {
              bytes += u.bytes.length
              h = fnv(h, u.boardId + u.bytes.join(',') + u.timesNs.join(','))
            }
          }
        }
        step(WARMUP_MS)
        const t0 = performance.now()
        step(SIM_MS)
        const wall = performance.now() - t0
        core.dispose()
        console.info(
          `BOARDSPEED ${name} ${(SIM_MS / wall).toFixed(3)}x sim=${SIM_MS}ms wall=${wall.toFixed(0)}ms hash=${(h >>> 0).toString(16)} bytes=${bytes}`,
        )
      },
      300_000,
    )
  }
})
