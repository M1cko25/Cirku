import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import type { ProjectDocument } from '@cirku/project-format'
import { getTemplate } from '@/services/templates'
import { getProjectBreadboardContacts } from '@/services/wireService'
import type { TemplateId } from '@/types/templates'
import { SimSessionCore } from './simSessionCore'
import type { SimBoardConfig, SimSessionConfig, SimSnapshot } from './simTypes'

/*
 * Test helpers for the starter templates (7.1, 9.16): build a template, give each board its prebuilt
 * firmware (packages/emulators/src/fixtures/templates, built by tools/templates/build-fixtures.mjs from
 * services/templates/firmware*.ts) and run it through the session core the sim worker uses.
 */

const FIX = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../packages/emulators/src/fixtures/templates',
)

export const TEMPLATE_NOW = '2026-12-21T00:00:00.000Z'

export function buildTemplate(id: TemplateId): ProjectDocument {
  return getTemplate(id)!.build({ id: `tpl-${id}`, now: TEMPLATE_NOW })
}

/**
 * The boards of a template, each with its firmware: `.hex` (Uno) and `.wasm` (ESP32 HAL) files by
 * name, and the Pi's Python straight from the project file (what the user would run).
 */
export function templateBoards(
  doc: ProjectDocument,
  firmware: Readonly<Record<string, string>> = {},
): SimBoardConfig[] {
  return doc.devices.map((device) => {
    const part = doc.parts.find((p) => p.id === device.partInstanceId)!
    const base = { id: part.id, partId: part.partId }
    if (part.partId === 'pi4b') {
      const python = doc.files.find((f) => f.path === device.mainFile)!.content
      return { ...base, mcu: 'pi', hex: '', python } as SimBoardConfig
    }
    const name = firmware[part.id]
    if (!name) throw new Error(`no firmware fixture named for ${part.id}`)
    if (name.endsWith('.wasm')) {
      return {
        ...base,
        mcu: 'esp32-hal',
        hex: '',
        wasm: new Uint8Array(readFileSync(join(FIX, name))),
      } as SimBoardConfig
    }
    return {
      ...base,
      mcu: 'atmega328p',
      hex: readFileSync(join(FIX, name), 'utf8'),
    } as SimBoardConfig
  })
}

export function templateConfig(
  doc: ProjectDocument,
  firmware: Readonly<Record<string, string>> = {},
  seed = 7,
): SimSessionConfig {
  const manifests = [...new Set(doc.parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed,
    parts: doc.parts,
    wires: doc.wires,
    contacts: getProjectBreadboardContacts(doc.parts),
    manifests,
    boards: templateBoards(doc, firmware),
    customBehaviours: [],
    world: { environment: doc.environment, scene: doc.scene, parts: doc.parts },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

export interface TemplateRun {
  readonly core: SimSessionCore
  /** Everything a board printed on its serial port / Pi stdout so far. */
  serial(boardId: string): string
  visual<T>(partId: string): T | undefined
  network(): SimSnapshot['network']
  /** Brightness per LED part (0 = off) as of the last snapshot (snapshots only carry changes). */
  leds(): Readonly<Record<string, number>>
  /** Run `ms` of simulated time in `sliceMs` steps, calling `sample` after each one. */
  step(ms: number, sample?: (run: TemplateRun) => void, sliceMs?: number): void
}

const cores: SimSessionCore[] = []

/** Dispose every session started with `startTemplate`; call it from `afterEach`. */
export function disposeTemplateRuns(): void {
  for (const c of cores.splice(0)) c.dispose()
}

export async function startTemplate(cfg: SimSessionConfig): Promise<TemplateRun> {
  const core = new SimSessionCore(cfg, { guestLauncher: createNodeGuestLauncher() })
  cores.push(core)
  await core.bootGuests()
  const serial: Record<string, string> = {}
  let visuals: Record<string, unknown> = {}
  let network: SimSnapshot['network']
  let leds: Record<string, number> = {}
  const run: TemplateRun = {
    core,
    serial: (id) => serial[id] ?? '',
    visual: <T>(id: string) => visuals[id] as T | undefined,
    network: () => network,
    leds: () => leds,
    step(ms, sample, sliceMs = 50) {
      for (let i = 0; i < ms / sliceMs; i++) {
        core.stepSlices(sliceMs)
        const snap = core.takeSnapshot()
        if (snap.visuals) visuals = snap.visuals as Record<string, unknown>
        if (snap.network) network = snap.network
        if (snap.leds) leds = snap.leds
        for (const u of snap.uart) {
          serial[u.boardId] = (serial[u.boardId] ?? '') + String.fromCharCode(...u.bytes)
        }
        sample?.(run)
      }
    },
  }
  return run
}
