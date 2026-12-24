// @vitest-environment node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseProject, serializeProject, type ProjectDocument } from '@cirku/project-format'
import { KNOWN_THROUGH_HOLE_PINS } from '@cirku/parts/breadboard'
import { afterEach, describe, expect, it } from 'vitest'
import { evaluateCircuitErc } from '@/services/ercService'
import { nightLight, tankRefill, trafficLight } from '@/services/exampleProjects'
import { findSecrets } from '@/services/market/secrets'
import { matchingTemplate } from '@/services/market/templates'
import { WIRE } from '@/services/templates/builder'
import { getProjectBreadboardContacts } from '@/services/wireService'
import { disposeTemplateRuns, startTemplate, templateConfig } from './templateHarness'

/** `examples/marketplace`: rewrite the files with `CIRKU_WRITE_EXAMPLE_PROJECTS=1`. */
const DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../examples/marketplace')
const WRITE = process.env.CIRKU_WRITE_EXAMPLE_PROJECTS === '1'

const EXAMPLES = [
  { file: 'night-light', build: nightLight },
  { file: 'traffic-light', build: trafficLight },
  { file: 'tank-refill', build: tankRefill },
]

afterEach(disposeTemplateRuns)

const start = (doc: ProjectDocument, hex: string) =>
  startTemplate(templateConfig(doc, { 'uno-1': `example-${hex}-uno.hex` }))

describe('example projects for the marketplace', () => {
  it.each(EXAMPLES)('$file.cirku is up to date and opens', ({ file, build }) => {
    const text = serializeProject(build())
    const path = resolve(DIR, `${file}.cirku`)
    if (WRITE) {
      mkdirSync(DIR, { recursive: true })
      writeFileSync(path, text)
    }
    expect(readFileSync(path, 'utf8').replaceAll('\r\n', '\n')).toBe(text)
    expect(parseProject(text)).toMatchObject({ ok: true })
  })

  it.each(EXAMPLES)('$file can be published: no secrets, not a starter template', ({ build }) => {
    const doc = build()
    expect(findSecrets(doc)).toEqual([])
    expect(matchingTemplate(doc)).toBeFalsy()
  })

  it.each(EXAMPLES)('$file has a clean circuit check', ({ build }) => {
    const doc = build()
    const { problems } = evaluateCircuitErc(doc.parts, doc.wires)
    expect(problems.map((p) => p.message)).toEqual([])
  })

  it.each(EXAMPLES)('$file: legs in the breadboard, ground wires black', ({ build }) => {
    const doc = build()
    const contacts = getProjectBreadboardContacts(doc.parts)
    const { result } = evaluateCircuitErc(doc.parts, doc.wires)
    for (const p of doc.parts.filter((x) => x.partId in KNOWN_THROUGH_HOLE_PINS)) {
      if (p.partId.startsWith('breadboard')) continue
      const legs = contacts.filter((c) => c.from.partInstanceId === p.id)
      expect(legs, p.id).toHaveLength(KNOWN_THROUGH_HOLE_PINS[p.partId]!.length)
    }
    for (const w of doc.wires) {
      const net = result.getPinNet(w.from.partInstanceId, w.from.pinId)!
      const ground = net.pins.some((r) => /^(GND|negative)/.test(r.pinId))
      expect(w.color === WIRE.ground, `${w.from.pinId} to ${w.to.pinId}`).toBe(ground)
    }
  })
})

describe('the examples do what their listing says', () => {
  it('night light: on in the dark, off by day', async () => {
    const run = await start(nightLight(), 'night-light')
    const seen: { hour: number; lit: boolean }[] = []
    let ms = 0
    run.step(42_000, (r) => {
      ms += 50
      seen.push({ hour: (15 + (ms / 60_000) * 24) % 24, lit: (r.leds()['led-1'] ?? 0) > 0.1 })
    })
    const at = (from: number, to: number) => seen.filter((s) => s.hour > from && s.hour < to)
    expect(at(22, 24).every((s) => s.lit)).toBe(true)
    expect(at(0, 4).every((s) => s.lit)).toBe(true)
    expect(at(15, 17).some((s) => s.lit)).toBe(false)
    // One change at dusk and one at dawn: no flicker.
    expect(seen.filter((s, i) => i > 0 && s.lit !== seen[i - 1]!.lit)).toHaveLength(2)
  }, 90_000)

  it('traffic light: one lamp at a time, and the button ends green early', async () => {
    const doc = trafficLight()
    const run = await start(doc, 'traffic-light')
    const lit = () => ['red', 'yellow', 'green'].filter((c) => (run.leds()[`led-${c}`] ?? 0) > 0.1)
    run.step(5000)
    expect(lit()).toEqual(['green'])
    run.step(6000)
    expect(lit()).toEqual(['yellow'])
    run.step(2000)
    expect(lit()).toEqual(['red'])
    run.step(4500)
    expect(lit()).toEqual(['green'])
    run.core.setButtonPressed('button-1', true)
    run.step(200)
    run.core.setButtonPressed('button-1', false)
    run.step(2500)
    expect(run.serial('uno-1')).toContain('button pressed')
    expect(lit()).toEqual(['yellow'])
  }, 90_000)

  it('tank refill: the pump starts at low water and stops when full', async () => {
    const run = await start(tankRefill(), 'tank-refill')
    run.step(60_000)
    const pump = run
      .serial('uno-1')
      .split('\n')
      .map((l) => /^level (\d+) {2}pump (on|off)/.exec(l.trim()))
      .filter((m) => m !== null)
    const states = pump.map((m) => m[2]!).filter((s, i, all) => s !== all[i - 1])
    expect(states.slice(0, 3)).toEqual(['off', 'on', 'off'])
    const levels = pump.slice(4).map((m) => Number(m[1]))
    expect(Math.min(...levels)).toBeGreaterThan(200)
    expect(Math.max(...levels)).toBeLessThan(430)
  }, 90_000)
})
