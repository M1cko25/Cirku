/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  type DataTexture,
  type Material,
  type Texture,
} from 'three'
import { describe, expect, it } from 'vitest'
import {
  applyLcdScreen,
  applyMotorAngle,
  applyNeoPixelColors,
  applyOledScreen,
  applyRelayVisual,
  applyRgbLed,
  applySeg7Display,
  applySolenoidLatch,
  applySoundRings,
  MOTOR_SHAFT_MARKER_NAME,
  SOUND_RINGS_NAME,
} from './partVisuals'

/*
 * Output parts audit (ADR-067): the real .glb of every output part, read the way the app loads it
 * (node and material names), against the functions that animate it. A wrong node name means the
 * model never moves, so the names are checked here against the files, not against hand-made meshes.
 */

const PARTS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../parts/src')

/** CI checks out without Git LFS, so the .glb files there are text pointers: skip the model tests then. */
const MODELS_PRESENT = !readFileSync(join(PARTS_DIR, 'actuators/fan_5v_40mm/model.glb'))
  .subarray(0, 64)
  .toString('utf8')
  .startsWith('version https://git-lfs')

interface Gltf {
  nodes: { name?: string; mesh?: number; translation?: number[]; children?: number[] }[]
  meshes: { primitives: { material?: number; attributes: Record<string, number> }[] }[]
  materials: { name?: string }[]
  accessors: {
    min?: number[]
    max?: number[]
    bufferView: number
    byteOffset?: number
    count: number
  }[]
  bufferViews: { byteOffset?: number }[]
}

function readGlb(rel: string): { gltf: Gltf; bin: Buffer } {
  const b = readFileSync(join(PARTS_DIR, rel, 'model.glb'))
  const jsonLen = b.readUInt32LE(12)
  const gltf = JSON.parse(b.subarray(20, 20 + jsonLen).toString('utf8')) as Gltf
  return { gltf, bin: b.subarray(20 + jsonLen + 8) }
}

/** The model as a three.js tree: a Mesh (named like the node, material named like the glTF one) per mesh node. */
function loadGlbTree(rel: string): Group {
  const { gltf } = readGlb(rel)
  const root = new Group()
  for (const node of gltf.nodes) {
    let obj: Object3D
    if (node.mesh !== undefined) {
      const prim = gltf.meshes[node.mesh]!.primitives[0]!
      const mat = new MeshStandardMaterial({
        name: prim.material !== undefined ? (gltf.materials[prim.material]?.name ?? '') : '',
      })
      obj = new Mesh(new BoxGeometry(0.01, 0.01, 0.01), mat)
    } else {
      obj = new Group()
    }
    obj.name = node.name ?? ''
    root.add(obj)
  }
  return root
}

const nodeNames = (rel: string) => readGlb(rel).gltf.nodes.map((n) => n.name)

function node(rel: string, name: string) {
  const n = readGlb(rel).gltf.nodes.find((x) => x.name === name)
  if (!n) throw new Error(`${rel} has no node ${name}`)
  return n
}

/** UV of the screen quad: the z (depth) of the edge where v = 0, and of the edge where v = 1. */
function screenUvEdges(rel: string): { zAtV0: number; zAtV1: number } {
  const { gltf, bin } = readGlb(rel)
  const screen = gltf.nodes.find((n) => n.name === 'screen')!
  const prim = gltf.meshes[screen.mesh!]!.primitives[0]!
  const read = (accessor: number, comps: number) => {
    const a = gltf.accessors[accessor]!
    const off = (gltf.bufferViews[a.bufferView]!.byteOffset ?? 0) + (a.byteOffset ?? 0)
    const out: number[][] = []
    for (let i = 0; i < a.count; i++) {
      out.push(Array.from({ length: comps }, (_, c) => bin.readFloatLE(off + (i * comps + c) * 4)))
    }
    return out
  }
  const pos = read(prim.attributes.POSITION!, 3)
  const uv = read(prim.attributes.TEXCOORD_0!, 2)
  const z = (v: number) => {
    const zs = pos.filter((_, i) => Math.abs(uv[i]![1]! - v) < 1e-3).map((p) => p[2]!)
    return zs.reduce((a, b) => a + b, 0) / zs.length
  }
  return { zAtV0: z(0), zAtV1: z(1) }
}

const ANIMATED: readonly (readonly [string, readonly string[]])[] = [
  ['actuators/fan_5v_40mm', ['anim_rotor']],
  ['actuators/motor_130', ['anim_shaft']],
  ['actuators/tt_motor', ['anim_wheel']],
  ['actuators/solenoid_lock_12v', ['anim_latch']],
  ['actuators/servo_sg90', ['anim_horn']],
  ['actuators/pump_mini', ['body']],
  ['actuators/relay_1ch', ['light_power', 'light_status']],
  ['drivers/l298n', ['light_power']],
  ['displays/oled_096_i2c', ['screen']],
  ['displays/lcd_1602', ['screen']],
  ['displays/lcd_1602_i2c', ['screen']],
  ['basic/led_3mm', ['light_die', 'lens']],
  ['basic/led_5mm', ['light_die', 'lens']],
  ['basic/rgb_led_ca', ['light_r', 'light_g', 'light_b']],
  ['basic/rgb_led_cc', ['light_r', 'light_g', 'light_b']],
]

describe.skipIf(!MODELS_PRESENT)('output part models carry the nodes the animations target', () => {
  it.each(ANIMATED)('%s has %j', (rel, names) => {
    const have = nodeNames(rel)
    for (const n of names) expect(have, `${rel} node ${n}`).toContain(n)
  })

  it('has 7-segment nodes light_d<digit><segment> for every digit', () => {
    const one = nodeNames('displays/seg7_1digit')
    for (const seg of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'])
      expect(one).toContain(`light_d0${seg}`)
    const four = nodeNames('displays/seg7_4digit_tm1637')
    for (let d = 0; d < 4; d++) {
      for (const seg of ['a', 'b', 'c', 'd', 'e', 'f', 'g'])
        expect(four).toContain(`light_d${d}${seg}`)
    }
    expect(four).toContain('light_colon')
  })

  it.each([
    ['lights/neopixel_ring_16', 16],
    ['lights/neopixel_strip_8', 8],
    ['lights/neopixel_stick_8', 8],
    ['lights/neopixel_single', 1],
  ] as const)('%s has %i light_px nodes', (rel, count) => {
    const have = nodeNames(rel).filter((n) => /^light_px\d+$/.test(n ?? ''))
    expect(have).toHaveLength(count)
  })
})

describe.skipIf(!MODELS_PRESENT)('animations act on the real models', () => {
  it('spins the fan, the 130 motor, the TT wheel and shakes the pump', () => {
    for (const rel of ['actuators/fan_5v_40mm', 'actuators/motor_130', 'actuators/tt_motor']) {
      const root = loadGlbTree(rel)
      expect(applyMotorAngle(root, 1.2), rel).toBe(true)
    }
    const fan = loadGlbTree('actuators/fan_5v_40mm')
    applyMotorAngle(fan, 1.2)
    expect(fan.getObjectByName('anim_rotor')!.rotation.y).toBeCloseTo(1.2)
    const pump = loadGlbTree('actuators/pump_mini')
    expect(applyMotorAngle(pump, 0.4, 1)).toBe(true)
  })

  it('gives the bare 130-motor shaft a visible paddle once', () => {
    const motor = loadGlbTree('actuators/motor_130')
    applyMotorAngle(motor, 0.3)
    applyMotorAngle(motor, 0.6)
    const markers: Object3D[] = []
    motor.traverse((o) => o.name === MOTOR_SHAFT_MARKER_NAME && markers.push(o))
    expect(markers).toHaveLength(1)
    expect(markers[0]!.parent!.name).toBe('anim_shaft')
  })

  it('moves the solenoid latch and lights the relay and L298N power LEDs', () => {
    const sol = loadGlbTree('actuators/solenoid_lock_12v')
    expect(applySolenoidLatch(sol, 1)).toBe(true)
    const relay = loadGlbTree('actuators/relay_1ch')
    expect(applyRelayVisual(relay, { powered: true, energized: true }, [])).toBe(true)
    const drv = loadGlbTree('drivers/l298n')
    expect(applyRelayVisual(drv, { powered: true, energized: false }, [])).toBe(true)
    const green = (drv.getObjectByName('light_power') as Mesh).material as MeshStandardMaterial
    expect(green.emissiveIntensity).toBeGreaterThan(1)
  })

  it('lights every one of the 16 NeoPixel ring pixels in its own colour', () => {
    const ring = loadGlbTree('lights/neopixel_ring_16')
    const rgb = new Uint8Array(48)
    for (let i = 0; i < 16; i++) {
      rgb[i * 3] = 255 - i * 16
      rgb[i * 3 + 1] = i * 16
      rgb[i * 3 + 2] = i === 15 ? 255 : 0
    }
    expect(applyNeoPixelColors(ring, { pixelsRgb: rgb, pixelCount: 16 }, [])).toBe(true)
    const seen = new Set<string>()
    for (let i = 0; i < 16; i++) {
      const m = (ring.getObjectByName(`light_px${i}`) as Mesh).material as MeshStandardMaterial
      expect(m.emissiveIntensity, `px${i}`).toBeGreaterThan(0)
      seen.add(m.emissive.getHexString())
    }
    expect(seen.size).toBe(16)
  })

  it('mixes the three RGB dies (red + half green = orange-yellow, blue dark)', () => {
    for (const rel of ['basic/rgb_led_cc', 'basic/rgb_led_ca']) {
      const led = loadGlbTree(rel)
      const clones: Material[] = []
      expect(applyRgbLed(led, { r: 1, g: 0.5, b: 0 }, clones), rel).toBe(true)
      const die = (n: string) => (led.getObjectByName(n) as Mesh).material as MeshStandardMaterial
      expect(die('light_r').emissiveIntensity).toBeGreaterThan(1)
      expect(die('light_g').emissiveIntensity).toBeGreaterThan(0.5)
      expect(die('light_b').emissiveIntensity).toBe(0)
      expect(die('light_r').emissiveIntensity).toBeGreaterThan(die('light_g').emissiveIntensity)
    }
  })

  it('shows sound rings only while the buzzer sounds', () => {
    for (const rel of ['actuators/buzzer_active', 'actuators/buzzer_passive']) {
      const buzzer = loadGlbTree(rel)
      expect(applySoundRings(buzzer, { active: true, volume: 1, frequencyHz: 2300 }, 0.3)).toBe(
        true,
      )
      const rings = buzzer.getObjectByName(SOUND_RINGS_NAME)!
      expect(rings.visible).toBe(true)
      expect(rings.children).toHaveLength(3)
      applySoundRings(buzzer, { active: false, volume: 0, frequencyHz: 0 }, 0.4)
      expect(rings.visible).toBe(false)
    }
  })

  it('lights the 7-segment models by their light_d nodes', () => {
    const one = loadGlbTree('displays/seg7_1digit')
    const seg = new Uint8Array([0b0000110]) // "1": b + c
    expect(
      applySeg7Display(one, { segments: seg, colon: false, brightness: 1, on: true }, []),
    ).toBe(true)
    const m = (n: string) => (one.getObjectByName(n) as Mesh).material as MeshStandardMaterial
    expect(m('light_d0b').emissiveIntensity).toBeGreaterThan(0)
    expect(m('light_d0a').emissiveIntensity).toBe(0)
  })
})

describe.skipIf(!MODELS_PRESENT)('screen orientation follows the model', () => {
  it.each(['displays/oled_096_i2c', 'displays/lcd_1602'])(
    '%s: texture row 0 (v = 0) is the header side, which is the top of the display',
    (rel) => {
      const { zAtV0, zAtV1 } = screenUvEdges(rel)
      const header = nodeNames(rel).filter((n) => n?.startsWith('pin_'))
      const pinZ = header.map((n) => node(rel, n!).translation![2]!)
      const headerZ = pinZ.reduce((a, b) => a + b, 0) / pinZ.length
      // The v = 0 edge of the glass is the one nearer to the pin header.
      expect(Math.abs(zAtV0 - headerZ)).toBeLessThan(Math.abs(zAtV1 - headerZ))
    },
  )

  it('draws OLED framebuffer row 0 (the top line) on texture row 0', () => {
    const root = loadGlbTree('displays/oled_096_i2c')
    const fb = new Uint8Array(1024)
    fb[0] = 0x01 // pixel (0, 0)
    const textures: Texture[] = []
    expect(
      applyOledScreen(
        root,
        { width: 128, height: 64, framebuffer: fb, displayOn: true, inverted: false },
        [],
        textures,
      ),
    ).toBe(true)
    const data = (textures[0] as DataTexture).image.data as Uint8Array
    expect(data[0]).toBeGreaterThan(180)
    expect(data[63 * 128 * 4]).toBeLessThan(20)
  })

  it('puts text on the real LCD models', () => {
    for (const rel of ['displays/lcd_1602', 'displays/lcd_1602_i2c']) {
      const root = loadGlbTree(rel)
      const textures: Texture[] = []
      const chars = new Uint8Array(32).fill(0x20)
      chars[0] = 0x41
      expect(
        applyLcdScreen(
          root,
          {
            cols: 16,
            rows: 2,
            chars,
            cgram: new Uint8Array(64),
            displayOn: true,
            cursorOn: false,
            blinkOn: false,
            cursor: null,
            backlight: true,
            backlightColor: 'blue',
          },
          [],
          textures,
        ),
        rel,
      ).toBe(true)
    }
  })
})
