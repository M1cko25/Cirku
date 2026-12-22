import { describe, expect, it } from 'vitest'
import { createDefaultBehaviourRegistry } from '../behaviours'
import { partManifestSchema } from '../sdk/schema'
import type { PartManifest } from '../types'
import { createBlankPartSpec, partSpecSchema } from '../spec/schema'
import {
  buildDraftManifest,
  checkCustomPartDraft,
  customPartBadge,
  customPartMetaSchema,
  makeCustomPartId,
  readCirkuPart,
  registerCustomPartBehaviours,
  writeCirkuPart,
  type CustomPartDraft,
  type CustomPartPackage, pinNeedsVoltage } from './index'

const library = new Map<string, PartManifest>([
  [
    'pir_hcsr501',
    {
      id: 'pir_hcsr501',
      name: 'PIR motion sensor',
      category: 'sensors',
      fidelity: 'behavioural',
      pins: [
        { id: 'VCC', label: 'VCC', type: 'power', voltage: 5 },
        { id: 'OUT', label: 'OUT', type: 'digital', voltage: 3.3 },
        { id: 'GND', label: 'GND', type: 'gnd', voltage: 0 },
      ],
    },
  ],
])

function draft(overrides: Partial<CustomPartDraft> = {}): CustomPartDraft {
  const spec = partSpecSchema.parse({
    body: { widthMm: 20, depthMm: 15 },
    features: [
      { kind: 'header', id: 'j1', xMm: 0, yMm: 0, cols: 3, pinIds: ['VCC', 'OUT', 'GND'] },
    ],
  })
  return {
    id: 'custom_motion_ab12',
    name: 'My motion sensor',
    category: 'sensors',
    pins: [
      { id: 'VCC', label: 'VCC', type: 'power', voltage: 5 },
      { id: 'OUT', label: 'OUT', type: 'digital', voltage: 3.3 },
      { id: 'GND', label: 'GND', type: 'gnd', voltage: 0 },
    ],
    spec,
    meta: { modelSource: 'spec', behaviour: { kind: 'based_on', partId: 'pir_hcsr501' } },
    hasModel: true,
    triangleCount: 100,
    ...overrides,
  }
}

describe('custom part checklist', () => {
  it('is clean for a complete draft', () => {
    expect(checkCustomPartDraft(draft(), { library })).toEqual([])
  })

  it('lists missing voltages, duplicate ids and missing names', () => {
    const issues = checkCustomPartDraft(
      draft({
        name: ' ',
        pins: [
          { id: 'VCC', label: 'VCC', type: 'power' },
          { id: 'VCC', label: 'OUT', type: 'digital' },
          { id: 'GND', label: 'GND', type: 'gnd' },
        ],
      }),
      { library },
    )
    expect(issues).toContain('Give the part a name')
    expect(issues).toContain('Pin id "VCC" is used twice')
    expect(issues).toContain('3 pins have no voltage')
  })

  it('requires every pin to be placed on a user model', () => {
    const issues = checkCustomPartDraft(
      draft({
        spec: null,
        meta: { modelSource: 'glb', behaviour: { kind: 'none' } },
        pins: [
          { id: 'A', label: 'A', type: 'digital', voltage: 5, position3d: [0, 0.01, 0] },
          { id: 'B', label: 'B', type: 'digital', voltage: 5 },
        ],
      }),
      { library },
    )
    expect(issues).toEqual(["1 pin isn't placed on the model yet"])
  })

  it('checks the triangle budget, template pins and script status', () => {
    expect(checkCustomPartDraft(draft({ triangleCount: 120_000 }), { library })).toContain(
      'Model has 120 k triangles (limit 50 k)',
    )
    const tpl = checkCustomPartDraft(
      draft({
        pins: [{ id: 'VCC', label: 'VCC', type: 'power', voltage: 5 }],
        spec: partSpecSchema.parse({
          body: { widthMm: 20, depthMm: 15 },
          features: [{ kind: 'header', id: 'j1', xMm: 0, yMm: 0, cols: 1, pinIds: ['VCC'] }],
        }),
        meta: { modelSource: 'spec', behaviour: { kind: 'template', template: 'analog_out' } },
      }),
      { library },
    )
    expect(tpl).toContain('The analog output template needs an analog pin (e.g. AO)')
    const script = checkCustomPartDraft(
      draft({ meta: { modelSource: 'spec', behaviour: { kind: 'script' } } }),
      { library, script: { status: 'failed', message: 'Took longer than 1 s' } },
    )
    expect(script).toContain('Behaviour script failed the sandbox test: Took longer than 1 s')
  })

  it('builds a manifest that passes the Part SDK schema', () => {
    const manifest = buildDraftManifest(draft())
    expect(partManifestSchema.safeParse(manifest).success).toBe(true)
    expect(manifest.behaviour).toBe('based_on:pir_hcsr501')
  })
})

describe('.cirkupart package', () => {
  const pkg: CustomPartPackage = {
    manifest: partManifestSchema.parse(buildDraftManifest(draft())),
    spec: createBlankPartSpec(),
    meta: customPartMetaSchema.parse({
      origin: 'ai',
      behaviour: { kind: 'based_on', partId: 'pir_hcsr501' },
      madeBy: 'Some AI',
    }),
    modelGlb: new Uint8Array([1, 2, 3, 4]),
    thumbnailPng: null,
    behaviourScript: null,
    sourceMd: '# My motion sensor\n',
  }

  it('round-trips and is byte-identical across writes', () => {
    const a = writeCirkuPart(pkg)
    const b = writeCirkuPart(pkg)
    expect(a).toEqual(b)
    const r = readCirkuPart(a)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.pkg.manifest.id).toBe('custom_motion_ab12')
    expect(r.pkg.meta.origin).toBe('ai')
    expect([...r.pkg.modelGlb!]).toEqual([1, 2, 3, 4])
    expect(r.pkg.sourceMd).toContain('My motion sensor')
  })

  it('rejects junk and packages without a model or spec', () => {
    expect(readCirkuPart(new Uint8Array([1, 2, 3])).ok).toBe(false)
    const bare = writeCirkuPart({ ...pkg, spec: null, modelGlb: null })
    const r = readCirkuPart(bare)
    expect(r.ok).toBe(false)
  })

  it('shows the right badge until the part is checked', () => {
    expect(customPartBadge({ origin: 'ai', verified: false })).toBe('AI-made, unverified')
    expect(customPartBadge({ origin: 'user', verified: false })).toBe('Custom')
    expect(customPartBadge({ origin: 'ai', verified: true })).toBeNull()
  })

  it('makes safe custom ids', () => {
    expect(makeCustomPartId('gizDuino X (ATmega)', 'A1b2')).toBe('custom_gizduino_x_atmega_a1b2')
  })

  it('registers based-on and template behaviours', () => {
    const registry = createDefaultBehaviourRegistry()
    registerCustomPartBehaviours(registry, [
      pkg,
      {
        manifest: { ...pkg.manifest, id: 'custom_out_1' },
        meta: { ...pkg.meta, behaviour: { kind: 'template', template: 'digital_out' } },
      },
    ])
    expect(registry.has('custom_motion_ab12')).toBe(true)
    const mod = registry.get('custom_out_1')!
    const inst = mod.create({
      partInstanceId: 'p1',
      partId: 'custom_out_1',
      manifest: { ...pkg.manifest, id: 'custom_out_1' },
      properties: { output_level: 'high' },
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      forward: [0, 0, 1],
      rng: { next: () => 0.5, nextInt: () => 0 } as never,
    })
    const out = inst.step({} as never)
    expect(out.pinDrives).toEqual({ OUT: { mode: 'output_high' } })
  })
})

describe('pins without a voltage', () => {
  it('passive legs and unconnected pins do not need one', () => {
    expect(pinNeedsVoltage('passive')).toBe(false)
    expect(pinNeedsVoltage('nc')).toBe(false)
    expect(pinNeedsVoltage('digital')).toBe(true)
    expect(pinNeedsVoltage('power')).toBe(true)
  })
})
