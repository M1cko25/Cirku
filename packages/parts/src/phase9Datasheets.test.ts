import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { partCatalog } from './index'

/*
 * Phase 9 (9.16): every part added in Phase 9 has a datasheet (`info` in part.json: shown in the
 * parts panel data and returned by `get_part_datasheet`). The list comes from the folders, so a new
 * chip, shield, base board or HAT without one fails here; the cameras are named.
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const folderIds = (dir: string): string[] =>
  readdirSync(join(HERE, dir), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)

const LOGIC_ICS = folderIds('ics')
/** Shields, ESP32 / NodeMCU / ESP32-CAM base boards and Pi HATs. */
const EXPANSION_BOARDS = folderIds('shields')
const CAMERAS = ['esp32_cam', 'picam_v2', 'picam_v3']

describe('Phase 9 parts all have a datasheet (9.16)', () => {
  it('knows the Phase 9 parts: 8 logic ICs, 13 expansion boards, 3 cameras', () => {
    expect(LOGIC_ICS).toHaveLength(8)
    expect(EXPANSION_BOARDS).toHaveLength(13)
    expect(EXPANSION_BOARDS).toEqual(
      expect.arrayContaining(['base_esp32_38', 'base_nodemcu', 'base_esp32cam_mb', 'hat_sense']),
    )
  })

  it.each([...LOGIC_ICS, ...EXPANSION_BOARDS, ...CAMERAS])('%s has a datasheet', (id) => {
    const manifest = partCatalog.get(id)
    expect(manifest, `${id} is in the catalog`).toBeDefined()
    const info = manifest!.info
    expect(info, `${id} has no datasheet (info in part.json)`).toBeDefined()
    expect(info!.function.length, `${id}: function`).toBeGreaterThan(30)
    expect(info!.package, `${id}: package`).toBeTruthy()
    expect(info!.notes?.length ?? 0, `${id}: notes`).toBeGreaterThan(0)
  })

  it.each(LOGIC_ICS)('%s lists every pin of its package and a truth table', (id) => {
    const manifest = partCatalog.get(id)!
    const info = manifest.info!
    expect(info.pinout, `${id}: pinout`).toHaveLength(manifest.pins.length)
    const physical = info.pinout!.map((p) => p.pin).sort((a, b) => a - b)
    expect(physical).toEqual(manifest.pins.map((_, i) => i + 1))
    for (const p of info.pinout!) expect(manifest.pins.some((x) => x.id === p.id), p.id).toBe(true)
    expect(info.truthTable?.rows.length, `${id}: truth table`).toBeGreaterThan(1)
  })

  it.each(EXPANSION_BOARDS)('%s datasheet says how it connects (mounts or is wired)', (id) => {
    const notes = partCatalog.get(id)!.info!.notes!.join(' ')
    expect(notes).toMatch(/mount|stack|sits|plug|header|ribbon|socket|pins/i)
  })
})
