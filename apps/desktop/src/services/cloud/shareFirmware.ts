import { gunzipSync, gzipSync, strFromU8, strToU8 } from 'fflate'
import type { Json, CirkuSupabase } from '@cirku/supabase-client'
import type { PartInstance, ProjectDocument } from '@cirku/project-format'
import { limitMessage } from '@/services/cloud/cloudProjectsService'
import {
  defaultSketchFor,
  getArduinoBoardSpec,
  hashSketchSource,
  isArduinoBoardPartId,
} from '@/services/compilerService'

/*
 * Compiled code of a shared project (ADR-113). The app compiles and uploads it on Share; the shared
 * page runs it. Each board's copy carries the hash of the code it was compiled from, so the page
 * never runs an old program next to newer code.
 */

export interface SharedBoardFirmware {
  /** `hashSketchSource` of the board type and code. */
  readonly hash: string
  /** Base64 of the gzipped firmware text (Intel HEX, `uf2:...` or `wasm:...`). */
  readonly data: string
}

/** By part instance id. */
export type SharedFirmware = Readonly<Record<string, SharedBoardFirmware>>

/** Unpacked firmware is never bigger than this; a bigger one is refused, not run. */
const MAX_FIRMWARE_CHARS = 24 * 1024 * 1024

export function packFirmware(firmware: string): string {
  const bytes = gzipSync(strToU8(firmware), { level: 9, mtime: 0 })
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** Null when the data is broken. */
export function unpackFirmware(data: string): string | null {
  try {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    // gzip stores the unpacked length in its last 4 bytes.
    const size = new DataView(bytes.buffer).getUint32(bytes.length - 4, true)
    if (size > MAX_FIRMWARE_CHARS) return null
    return strFromU8(gunzipSync(bytes, { out: new Uint8Array(size) }))
  } catch {
    return null
  }
}

/** Hash of the code a board of this project runs; null for parts that are not compiled boards. */
export function boardSourceHash(
  project: Pick<ProjectDocument, 'devices' | 'files'>,
  board: Pick<PartInstance, 'id' | 'partId'>,
): string | null {
  const spec = getArduinoBoardSpec(board.partId)
  if (!spec) return null
  const mainFile =
    project.devices.find((d) => d.partInstanceId === board.id)?.mainFile ?? `${board.id}/sketch.ino`
  const source =
    project.files.find((f) => f.path === mainFile)?.content ?? defaultSketchFor(board.partId)
  return hashSketchSource(spec.fqbn, source)
}

/** Unpacked firmware per board, or null when a board has none that matches its code. */
export function firmwareForProject(
  project: Pick<ProjectDocument, 'devices' | 'files' | 'parts'>,
  firmware: SharedFirmware,
): Map<string, string> | null {
  const out = new Map<string, string>()
  for (const board of project.parts) {
    if (!isArduinoBoardPartId(board.partId)) continue
    const shared = Object.hasOwn(firmware, board.id) ? firmware[board.id] : undefined
    if (!shared || shared.hash !== boardSourceHash(project, board)) return null
    const text = unpackFirmware(shared.data)
    if (text === null) return null
    out.set(board.id, text)
  }
  return out
}

export async function saveProjectFirmware(
  client: CirkuSupabase,
  projectId: string,
  firmware: SharedFirmware,
): Promise<void> {
  const { error } = await client.rpc('save_project_firmware', {
    p_project_id: projectId,
    p_boards: firmware as unknown as Json,
  })
  if (error) throw new Error(limitMessage(error.message) ?? error.message)
}
