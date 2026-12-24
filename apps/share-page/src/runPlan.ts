import { isArduinoBoardPartId, getArduinoBoardSpec } from '@/services/compilerService'
import { firmwareForProject, type SharedFirmware } from '@/services/cloud/shareFirmware'
import { evaluateCircuitErc, formatBlockingRunMessage } from '@/services/ercService'
import { isPiPartId, piFilesOf } from '@/services/piFiles'
import { firmwareBoardConfig, piBoardConfig } from '@/services/simSession'
import type { SimBoardConfig } from '@/sim/simTypes'
import { piPackagesFor } from '@cirku/emulators'
import { partCatalog } from '@cirku/parts'
import type { ProjectDocument } from '@cirku/project-format'

/** What the page can do with a shared project (tested in runPlan.test.ts). */
export type RunPlan =
  | { ok: false; reason: string }
  | {
      ok: true
      boards: SimBoardConfig[]
      /** ESP32, ESP8266 and Raspberry Pi boards need a cross-origin isolated page. */
      needsIsolation: boolean
      /** Things that don't work on the page, shown next to the Run button. */
      notes: string[]
    }

export const NOT_COMPILED =
  "Can't run here yet. The owner needs to share it again from the newest Cirku."

export function planRun(doc: ProjectDocument, firmware: SharedFirmware | undefined): RunPlan {
  const partById = new Map(doc.parts.map((p) => [p.id, p]))
  for (const device of doc.devices) {
    const part = partById.get(device.partInstanceId)
    if (part && !isArduinoBoardPartId(part.partId) && !isPiPartId(part.partId)) {
      return blocked(`${part.name} is not a built-in board`)
    }
  }

  const pis = doc.parts.filter((p) => isPiPartId(p.partId))
  const packages = piPackagesFor(pis.flatMap((pi) => Object.values(piFilesOf(doc, pi.id))))
  if (packages.length > 0) return blocked(`the Python code needs ${packages.join(' and ')}`)

  const problem = formatBlockingRunMessage(evaluateCircuitErc(doc.parts, doc.wires).blockingErrors)
  if (problem) return { ok: false, reason: problem }

  const compiled = firmwareForProject(doc, firmware ?? {})
  if (!compiled) return { ok: false, reason: NOT_COMPILED }

  const boards: SimBoardConfig[] = []
  let needsIsolation = pis.length > 0
  for (const board of doc.parts) {
    const text = compiled.get(board.id)
    if (text === undefined) continue
    const config = firmwareBoardConfig(board, text)
    if (!config) return { ok: false, reason: NOT_COMPILED }
    boards.push(config)
    if (getArduinoBoardSpec(board.partId)?.mcu.endsWith('-hal')) needsIsolation = true
  }
  for (const pi of pis) boards.push(piBoardConfig(doc, pi))

  const notes: string[] = []
  const custom = doc.parts.filter((p) => !partCatalog.has(p.partId)).map((p) => p.name)
  if (custom.length > 0) notes.push(`Does nothing here (made by the owner): ${custom.join(', ')}`)
  if (doc.parts.some((p) => partCatalog.get(p.partId)?.camera)) {
    notes.push('Cameras show a test picture here.')
  }
  if (doc.realNetwork?.enabled) notes.push('The real internet is off here.')
  return { ok: true, boards, needsIsolation, notes }
}

function blocked(why: string): RunPlan {
  return { ok: false, reason: `Can't run here: ${why}. Open it in Cirku to run it.` }
}
