import { describe, expect, it } from 'vitest'
import { createEmptyProject, type ProjectDocument } from '@cirku/project-format'
import { boardSourceHash, packFirmware } from '@/services/cloud/shareFirmware'
import { NOT_COMPILED, planRun } from './runPlan'

const HEX = ':00000001FF\n'
const WASM = 'wasm:AGFzbQEAAAA='

function project(partId: string, code: string, language: 'arduino' | 'python' = 'arduino') {
  const doc = createEmptyProject({ id: 'p1', now: '2026-12-24T00:00:00.000Z', name: 'Blink' })
  const mainFile = language === 'python' ? 'b1/main.py' : 'b1/sketch.ino'
  addPart(doc, 'b1', partId, 'My board')
  doc.devices = [{ id: 'd1', partInstanceId: 'b1', language, mainFile } as (typeof doc.devices)[0]]
  doc.files = [{ path: mainFile, content: code } as (typeof doc.files)[0]]
  return doc
}

function addPart(doc: ProjectDocument, id: string, partId: string, name: string) {
  doc.parts.push({
    id,
    partId,
    name,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    properties: {},
    pinLabels: {},
  })
}

function compiled(doc: ProjectDocument, text: string) {
  return { b1: { hash: boardSourceHash(doc, doc.parts[0]!)!, data: packFirmware(text) } }
}

describe('planRun', () => {
  it('runs an Uno with matching compiled code, without the extra page headers', () => {
    const doc = project('uno', 'void setup() {}')
    const plan = planRun(doc, compiled(doc, HEX))
    expect(plan).toMatchObject({ ok: true, needsIsolation: false, notes: [] })
    expect(plan.ok && plan.boards).toMatchObject([{ id: 'b1', hex: HEX }])
  })

  it('asks for a new share when the code is missing, older or of the wrong kind', () => {
    const doc = project('uno', 'void setup() {}')
    const firmware = compiled(doc, HEX)
    expect(planRun(doc, undefined)).toEqual({ ok: false, reason: NOT_COMPILED })
    doc.files[0]!.content = 'void setup() { /* changed */ }'
    expect(planRun(doc, firmware)).toEqual({ ok: false, reason: NOT_COMPILED })
    const esp = project('esp32_devkit_v1', 'void setup() {}')
    expect(planRun(esp, compiled(esp, HEX))).toEqual({ ok: false, reason: NOT_COMPILED })
  })

  it('ESP and Pi boards need the page headers; a Pi needs no compiled code', () => {
    for (const board of ['esp32_devkit_v1', 'esp8266_nodemcu']) {
      const doc = project(board, 'void setup() {}')
      expect(planRun(doc, compiled(doc, WASM))).toMatchObject({ ok: true, needsIsolation: true })
    }
    const pi = planRun(project('pi5', 'print(1)', 'python'), undefined)
    expect(pi).toMatchObject({ ok: true, needsIsolation: true })
    expect(pi.ok && pi.boards).toMatchObject([{ mcu: 'pi', python: 'print(1)' }])
  })

  it('says why Python with numpy and own boards do not run here', () => {
    const numpy = planRun(project('pi4b', 'import numpy', 'python'), undefined)
    expect(!numpy.ok && numpy.reason).toContain('needs numpy')
    const own = planRun(project('my-own-board', ''), undefined)
    expect(!own.ok && own.reason).toContain('My board is not a built-in board')
  })

  it('notes what stays off', () => {
    const doc = project('uno', '')
    addPart(doc, 'x1', 'my-own-sensor', 'Tilt sensor')
    const plan = planRun(doc, compiled(doc, HEX))
    expect(plan.ok && plan.notes).toEqual(['Does nothing here (made by the owner): Tilt sensor'])
  })
})
