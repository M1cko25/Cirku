import { describe, expect, it } from 'vitest'
import { BLINK_ATMEGA328P_HEX } from '@cirku/emulators'
import { createEmptyProject } from '@cirku/project-format'
import {
  boardSourceHash,
  firmwareForProject,
  packFirmware,
  unpackFirmware,
  type SharedFirmware,
} from './shareFirmware'

function blinkProject() {
  const doc = createEmptyProject({ id: 'p1', now: '2026-12-24T00:00:00.000Z', name: 'Blink' })
  doc.parts = [
    {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno',
      transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
      properties: {},
      pinLabels: {},
    },
  ]
  doc.devices = [
    { id: 'd1', partInstanceId: 'uno-1', language: 'arduino', mainFile: 'uno-1/sketch.ino' },
  ]
  doc.files = [{ path: 'uno-1/sketch.ino', content: 'void setup() {} void loop() {}' }]
  return doc
}

function shared(doc: ReturnType<typeof blinkProject>): SharedFirmware {
  return {
    'uno-1': {
      hash: boardSourceHash(doc, doc.parts[0]!)!,
      data: packFirmware(BLINK_ATMEGA328P_HEX),
    },
  }
}

describe('shared firmware', () => {
  it('packs firmware small and gets it back unchanged', () => {
    const big = `uf2:${btoa('\0\x01firmware'.repeat(20_000))}`
    const packed = packFirmware(big)
    expect(packed.length).toBeLessThan(big.length / 10)
    expect(packed).toMatch(/^[A-Za-z0-9+/]+={0,2}$/)
    expect(unpackFirmware(packed)).toBe(big)
  })

  it('refuses broken data and data that unpacks to something huge', () => {
    expect(unpackFirmware('not base64!')).toBeNull()
    expect(unpackFirmware(btoa('hello'))).toBeNull()
    const bytes = Uint8Array.from(atob(packFirmware('x')), (c) => c.charCodeAt(0))
    new DataView(bytes.buffer).setUint32(bytes.length - 4, 0xffff_ffff, true)
    expect(unpackFirmware(btoa(String.fromCharCode(...bytes)))).toBeNull()
  })

  it('gives the firmware only while it matches the code', () => {
    const doc = blinkProject()
    const firmware = shared(doc)
    expect(firmwareForProject(doc, firmware)?.get('uno-1')).toBe(BLINK_ATMEGA328P_HEX)
    doc.files[0]!.content += '\n// changed after sharing'
    expect(firmwareForProject(doc, firmware)).toBeNull()
    expect(firmwareForProject(doc, {})).toBeNull()
  })

  it('needs no firmware when nothing is compiled', () => {
    const doc = blinkProject()
    doc.parts = []
    expect(firmwareForProject(doc, {})?.size).toBe(0)
  })
})
