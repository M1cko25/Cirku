import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, ProjectDocument } from '@cirku/project-format'
import {
  decodeUf2Firmware,
  decodeWasmFirmware,
  getArduinoBoardSpec,
  isUf2Firmware,
  isWasmFirmware,
} from '@/services/compilerService'
import { getProjectBreadboardContacts } from '@/services/wireService'
import { PI_HOME, piFilesOf } from '@/services/piFiles'
import type { WorldProjectInput } from '@/services/worldService'
import type { SimBoardConfig, SimSessionConfig } from '@/sim/simTypes'

/*
 * Project document → what the simulation worker needs to start. Used by the app's simulation store
 * and by the shared project page (apps/share-page), so both run a project the same way (ADR-114).
 */

/** Plain JSON copy (drops Vue proxies) so data can be posted to the simulation worker. */
export function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

/** What the world simulation needs from the project, without the (large) embedded room models. */
export function worldInputFromProject(
  project: Pick<ProjectDocument, 'environment' | 'scene' | 'parts'>,
): WorldProjectInput {
  return plain({
    environment: project.environment,
    scene: {
      models: (project.scene.models ?? []).map((m) => ({ ...m, glbBase64: '' })),
    },
    // Only the water needs the parts, and most projects have none.
    ...(project.environment.water
      ? {
          parts: project.parts.map(({ id, partId, transform, properties }) => ({
            id,
            partId,
            transform,
            properties,
          })),
        }
      : {}),
  })
}

/**
 * A compiled board. `firmware` is Intel HEX, `uf2:<base64>` or `wasm:<base64>` (see
 * `compilerService`); null when it is not the kind this board runs.
 */
export function firmwareBoardConfig(
  board: Pick<PartInstance, 'id' | 'partId'>,
  firmware: string,
): SimBoardConfig | null {
  const spec = getArduinoBoardSpec(board.partId)
  if (!spec) return null
  const base = { id: board.id, partId: board.partId, mcu: spec.mcu }
  if (spec.mcu === 'esp32-hal' || spec.mcu === 'esp8266-hal') {
    return isWasmFirmware(firmware)
      ? { ...base, hex: '', wasm: decodeWasmFirmware(firmware) }
      : null
  }
  if (spec.mcu === 'rp2040') {
    return isUf2Firmware(firmware) ? { ...base, hex: '', uf2: decodeUf2Firmware(firmware) } : null
  }
  return { ...base, hex: firmware }
}

/** A Raspberry Pi runs its Python files on Pyodide: no compile step (ADR-047). */
export function piBoardConfig(
  project: Pick<ProjectDocument, 'files'>,
  pi: Pick<PartInstance, 'id' | 'partId'>,
  entryPath = `${PI_HOME}/main.py`,
): SimBoardConfig {
  const files = piFilesOf(project, pi.id)
  return {
    id: pi.id,
    partId: pi.partId,
    mcu: 'pi',
    hex: '',
    python: files[entryPath] ?? '',
    files,
  }
}

/** The project's part of a session config: parts, wires, contacts, part types and the world. */
export function sessionProjectConfig(
  project: ProjectDocument,
  catalog: ReadonlyMap<string, PartManifest>,
): Pick<SimSessionConfig, 'seed' | 'parts' | 'wires' | 'contacts' | 'manifests' | 'world'> & {
  sensorCurves: SimSessionConfig['sensorCurves']
} {
  const manifests: PartManifest[] = []
  for (const partId of new Set(project.parts.map((p) => p.partId))) {
    const manifest = catalog.get(partId)
    if (manifest) manifests.push(manifest)
  }
  return {
    seed: 1,
    parts: plain(project.parts),
    wires: plain(project.wires),
    contacts: plain(getProjectBreadboardContacts(project.parts)),
    manifests: plain(manifests),
    world: worldInputFromProject(project),
    sensorCurves: project.sensorCurves ? plain(project.sensorCurves) : undefined,
  }
}
