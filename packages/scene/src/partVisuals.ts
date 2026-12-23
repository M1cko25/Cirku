import {
  AdditiveBlending,
  Box3,
  BoxGeometry,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  Line,
  LineBasicMaterial,
  LineDashedMaterial,
  LineSegments,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  type Object3D,
  PlaneGeometry,
  RGBAFormat,
  RingGeometry,
  SphereGeometry,
  SRGBColorSpace,
  type Texture,
  UnsignedByteType,
} from 'three'
import { lcdGlyphRows } from '@cirku/parts/behaviours'
import type {
  Vec3,
  ViewportBoardLedState,
  ViewportLcdVisualState,
  ViewportNeoPixelVisualState,
  ViewportOledVisualState,
  ViewportRelayVisualState,
  ViewportSeg7VisualState,
} from './camera'
import type { ModelBounds } from './modelCache'

const NOOP_RAYCAST = () => {}

/** Material and mesh names matched in LED GLB models (`led_3mm`, `led_5mm`) for runtime lens tinting. */
export const LED_LENS_MATERIAL_NAME = 'M_LED_Lens'
export const LED_LENS_MESH_NAME = 'lens'

interface LedLensAppearance {
  hex: string
  opacity: number
}

export const LED_LENS_APPEARANCE: Readonly<Record<string, LedLensAppearance>> = {
  red: { hex: '#d01f19', opacity: 0.8 },
  green: { hex: '#16a34a', opacity: 0.8 },
  blue: { hex: '#2563eb', opacity: 0.8 },
  yellow: { hex: '#eab308', opacity: 0.82 },
  white: { hex: '#f4f4f5', opacity: 0.68 },
  orange: { hex: '#f97316', opacity: 0.8 },
}

const LED_EMISSIVE_HEX: Readonly<Record<string, string>> = {
  red: '#ff3b30',
  green: '#22c55e',
  blue: '#3b82f6',
  yellow: '#facc15',
  white: '#ffffff',
  orange: '#fb923c',
}

export const LED_DIE_MATERIAL_NAME = 'M_Emit_die'
export const LED_DIE_MESH_NAME = 'light_die'
export const LED_HALO_NAME = 'cirku-led-glow-halo'

function isColorMaterial(mat: Material): mat is Material & { color: Color; opacity: number } {
  return 'color' in mat && mat.color instanceof Color
}

function tintOneMaterial(
  mat: Material,
  appearance: LedLensAppearance,
  clonedMaterials: Material[],
): Material {
  let target = mat
  if (!mat.userData.cirkuTintCloned) {
    target = mat.clone()
    target.userData.cirkuTintCloned = true
    clonedMaterials.push(target)
  }
  if (isColorMaterial(target)) {
    target.color.set(appearance.hex)
    target.opacity = appearance.opacity
    target.transparent = true
    target.needsUpdate = true
  }
  return target
}

/**
 * Dynamically tint the LED lens material (`M_LED_Lens`, falling back to mesh name `lens`)
 * on an instantiated GLB clone without mutating the shared template material.
 * Any cloned materials are appended to `clonedMaterials` so the caller can dispose them.
 */
export function applyLedLensTint(
  root: Group,
  ledColor: string | undefined,
  clonedMaterials: Material[],
): boolean {
  if (!ledColor) return false
  const appearance = LED_LENS_APPEARANCE[ledColor.trim().toLowerCase()]
  if (!appearance) return false

  let matched = false
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    const isLensMesh = obj.name === LED_LENS_MESH_NAME
    if (Array.isArray(obj.material)) {
      let changed = false
      const next = obj.material.map((m) => {
        if (m.name === LED_LENS_MATERIAL_NAME || isLensMesh) {
          changed = true
          matched = true
          return tintOneMaterial(m, appearance, clonedMaterials)
        }
        return m
      })
      if (changed) obj.material = next
    } else if (obj.material.name === LED_LENS_MATERIAL_NAME || isLensMesh) {
      obj.material = tintOneMaterial(obj.material, appearance, clonedMaterials)
      matched = true
    }
  })
  return matched
}

function isEmissiveMaterial(
  mat: Material,
): mat is Material & { emissive: Color; emissiveIntensity: number } {
  return 'emissive' in mat && mat.emissive instanceof Color && 'emissiveIntensity' in mat
}

function cloneMaterialForOverride(mat: Material, clonedMaterials: Material[]): Material {
  if (mat.userData.cirkuTintCloned) return mat
  const cloned = mat.clone()
  cloned.userData.cirkuTintCloned = true
  clonedMaterials.push(cloned)
  return cloned
}

/**
 * Dynamically illuminate an LED's lens, internal die, and additive halo glow from `brightness` (`[0, 1]`).
 */
export function applyLedGlow(
  root: Group,
  ledColor: string | undefined,
  brightness: number,
  clonedMaterials: Material[],
): void {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(brightness) ? brightness : 0))
  const key = (ledColor ?? 'red').trim().toLowerCase()
  const emissiveHex = key.startsWith('#') ? key : (LED_EMISSIVE_HEX[key] ?? '#ff3b30')

  let lensCenterY = 0.0065

  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    const isLens = obj.name === LED_LENS_MESH_NAME
    const isDie = obj.name === LED_DIE_MESH_NAME

    if (isLens && obj.geometry) {
      if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox()
      if (obj.geometry.boundingBox) {
        lensCenterY = (obj.geometry.boundingBox.min.y + obj.geometry.boundingBox.max.y) * 0.5
      }
    }

    const updateMat = (mat: Material): Material => {
      const matIsLens = isLens || mat.name === LED_LENS_MATERIAL_NAME
      const matIsDie = isDie || mat.name === LED_DIE_MATERIAL_NAME
      if (!matIsLens && !matIsDie) return mat
      const target = cloneMaterialForOverride(mat, clonedMaterials)
      if (isEmissiveMaterial(target)) {
        if (clamped > 0.005) {
          target.emissive.set(emissiveHex)
          target.emissiveIntensity = matIsDie ? 0.6 + clamped * 3.0 : 0.25 + clamped * 1.35
        } else {
          target.emissive.set('#000000')
          target.emissiveIntensity = 0
        }
        target.needsUpdate = true
      }
      return target
    }

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(updateMat)
    } else {
      obj.material = updateMat(obj.material)
    }
  })

  // Soft additive glow halo sphere around the LED dome when lit
  let halo = root.getObjectByName(LED_HALO_NAME) as Mesh | undefined
  if (clamped > 0.01) {
    if (!halo) {
      const geo = new SphereGeometry(0.0075, 16, 16)
      const mat = new MeshBasicMaterial({
        color: emissiveHex,
        transparent: true,
        opacity: 0.36 * clamped,
        blending: AdditiveBlending,
        depthWrite: false,
      })
      clonedMaterials.push(mat)
      halo = new Mesh(geo, mat)
      halo.name = LED_HALO_NAME
      halo.position.set(0, lensCenterY, 0)
      halo.renderOrder = 6
      halo.raycast = NOOP_RAYCAST
      root.add(halo)
    } else if (halo.material instanceof MeshBasicMaterial) {
      halo.material.color.set(emissiveHex)
      halo.material.opacity = 0.14 + 0.32 * clamped
    }
    halo.visible = true
    const scale = 0.72 + 0.45 * clamped
    halo.scale.setScalar(scale)
  } else if (halo) {
    halo.visible = false
  }
}

const BOARD_LIGHT_CONFIG: ReadonlyArray<{
  readonly meshName: string
  readonly materialName: string
  readonly color: string
  readonly readIntensity: (state: ViewportBoardLedState) => number
}> = [
  {
    meshName: 'light_power',
    materialName: 'M_Emit_power',
    color: '#22c55e',
    readIntensity: (s) => (s.power ? 1 : 0),
  },
  {
    meshName: 'light_l13',
    materialName: 'M_Emit_l13',
    color: '#f59e0b',
    readIntensity: (s) => Math.min(1, Math.max(0, s.l13)),
  },
  {
    meshName: 'light_tx',
    materialName: 'M_Emit_tx',
    color: '#f59e0b',
    readIntensity: (s) => (s.tx ? 1 : 0),
  },
  {
    meshName: 'light_rx',
    materialName: 'M_Emit_rx',
    color: '#f59e0b',
    readIntensity: (s) => (s.rx ? 1 : 0),
  },
]

/** Illuminate onboard SMD indicator LEDs (`light_power`, `light_l13`, `light_tx`, `light_rx`) on MCU boards. */
export function applyBoardLedStates(
  root: Group,
  state: ViewportBoardLedState | undefined,
  clonedMaterials: Material[],
): void {
  const effective: ViewportBoardLedState = state ?? { power: false, l13: 0, tx: false, rx: false }
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    const cfg = BOARD_LIGHT_CONFIG.find(
      (c) =>
        obj.name === c.meshName ||
        (!Array.isArray(obj.material) && obj.material.name === c.materialName),
    )
    if (!cfg) return
    const level = cfg.readIntensity(effective)
    const updateMat = (mat: Material): Material => {
      const target = cloneMaterialForOverride(mat, clonedMaterials)
      if (isEmissiveMaterial(target)) {
        if (level > 0.01) {
          target.emissive.set(cfg.color)
          target.emissiveIntensity = 0.8 + level * 2.2
        } else {
          target.emissive.set('#000000')
          target.emissiveIntensity = 0
        }
        target.needsUpdate = true
      }
      return target
    }
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(updateMat)
    } else {
      obj.material = updateMat(obj.material)
    }
  })
}

export const SERVO_HORN_NODE_NAME = 'anim_horn'
export const OLED_SCREEN_MESH_NAME = 'screen'
export const OLED_SCREEN_MATERIAL_NAME = 'M_Screen'

/** Dynamically rotate a servo's `anim_horn` node to `angleDeg` around its vertical shaft (+Y in Three.js). */
export function applyServoAngle(root: Group, angleDeg: number | undefined): boolean {
  const horn = root.getObjectByName(SERVO_HORN_NODE_NAME)
  if (!horn) return false
  const clamped = Math.min(180, Math.max(0, Number.isFinite(angleDeg) ? angleDeg! : 90))
  // Center 90 deg at 0 rad so 0..180 sweeps symmetrically [-PI/2, +PI/2]
  horn.rotation.y = ((90 - clamped) * Math.PI) / 180
  return true
}

/** Illuminate relay module indicator LEDs (`light_power` green, `light_status` amber/red). */
export function applyRelayVisual(
  root: Group,
  state: ViewportRelayVisualState | undefined,
  clonedMaterials: Material[],
): boolean {
  const powered = state?.powered ?? false
  const energized = state?.energized ?? false
  let matched = false

  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    const isPower =
      obj.name === 'light_power' ||
      (!Array.isArray(obj.material) && obj.material.name === 'M_Emit_power')
    const channel = /^light_k([1-9])$/.exec(obj.name)
    const isStatus =
      channel !== null ||
      obj.name === 'light_status' ||
      (!Array.isArray(obj.material) && obj.material.name === 'M_Emit_status')
    if (!isPower && !isStatus) return
    matched = true
    const on = isPower
      ? powered
      : channel
        ? (state?.channels?.[Number(channel[1]) - 1] ?? false)
        : energized
    const hex = isPower ? '#22c55e' : '#ef4444'

    const updateMat = (mat: Material): Material => {
      const target = cloneMaterialForOverride(mat, clonedMaterials)
      if (isEmissiveMaterial(target)) {
        if (on) {
          target.emissive.set(hex)
          target.emissiveIntensity = 2.4
        } else {
          target.emissive.set('#000000')
          target.emissiveIntensity = 0
        }
        target.needsUpdate = true
      }
      return target
    }
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(updateMat)
    } else {
      obj.material = updateMat(obj.material)
    }
  })

  return matched
}

/**
 * Unpack an SSD1306 1-bit page-layout framebuffer (`width * height / 8` bytes) into an RGBA byte
 * buffer suitable for a Three.js `DataTexture`.
 */
export function unpackOledFramebufferToRgba(
  state: ViewportOledVisualState,
  targetRgba?: Uint8Array,
): Uint8Array {
  const { width, height, framebuffer, displayOn, inverted } = state
  const pixelCount = width * height
  const rgba =
    targetRgba && targetRgba.length === pixelCount * 4 ? targetRgba : new Uint8Array(pixelCount * 4)

  for (let y = 0; y < height; y++) {
    const page = y >> 3
    const bit = y & 7
    // The model's screen UVs follow the glTF convention (v = 0 on the header side, the top of the
    // module), and a DataTexture puts its first row at v = 0: row 0 of the display goes first.
    const dstRow = y * width
    for (let x = 0; x < width; x++) {
      const rawByte = framebuffer[page * width + x] ?? 0
      const rawBit = ((rawByte >> bit) & 1) !== 0
      const lit = displayOn ? (inverted ? !rawBit : rawBit) : false
      const off = (dstRow + x) * 4
      if (lit) {
        // Crisp cool-white/cyan OLED pixel
        rgba[off] = 210
        rgba[off + 1] = 242
        rgba[off + 2] = 255
        rgba[off + 3] = 255
      } else {
        rgba[off] = 6
        rgba[off + 1] = 10
        rgba[off + 2] = 16
        rgba[off + 3] = 255
      }
    }
  }
  return rgba
}

/** Render an SSD1306 OLED 128x64 framebuffer live onto the `screen` (`M_Screen`) mesh via DataTexture. */
export function applyOledScreen(
  root: Group,
  state: ViewportOledVisualState | undefined,
  clonedMaterials: Material[],
  ownedTextures: Texture[],
): boolean {
  let screenMesh: Mesh | null = null
  root.traverse((obj) => {
    if (screenMesh || !(obj instanceof Mesh) || !obj.material) return
    if (
      obj.name === OLED_SCREEN_MESH_NAME ||
      (!Array.isArray(obj.material) && obj.material.name === OLED_SCREEN_MATERIAL_NAME)
    ) {
      screenMesh = obj
    }
  })
  if (!screenMesh) return false

  const mesh = screenMesh as Mesh
  const effective: ViewportOledVisualState = state ?? {
    width: 128,
    height: 64,
    framebuffer: new Uint8Array(1024),
    displayOn: false,
    inverted: false,
  }

  let tex = mesh.userData.cirkuOledTexture as DataTexture | undefined
  if (!tex || tex.image.width !== effective.width || tex.image.height !== effective.height) {
    const rgba = unpackOledFramebufferToRgba(effective)
    tex = new DataTexture(rgba, effective.width, effective.height, RGBAFormat, UnsignedByteType)
    tex.magFilter = NearestFilter
    tex.minFilter = NearestFilter
    tex.colorSpace = SRGBColorSpace
    tex.generateMipmaps = false
    tex.needsUpdate = true
    mesh.userData.cirkuOledTexture = tex
    ownedTextures.push(tex)
  } else {
    unpackOledFramebufferToRgba(effective, tex.image.data as Uint8Array)
    tex.needsUpdate = true
  }

  const updateMat = (mat: Material): Material => {
    const target = cloneMaterialForOverride(mat, clonedMaterials)
    if (target instanceof MeshStandardMaterial || target instanceof MeshBasicMaterial) {
      target.map = tex
      if (target instanceof MeshStandardMaterial) {
        target.emissive.set('#ffffff')
        target.emissiveMap = tex
        target.emissiveIntensity = effective.displayOn ? 1.4 : 0.05
        target.roughness = 0.25
      }
      target.needsUpdate = true
    }
    return target
  }

  if (Array.isArray(mesh.material)) {
    mesh.material = mesh.material.map(updateMat)
  } else {
    mesh.material = updateMat(mesh.material)
  }
  return true
}

const SEG7_SEGMENT_NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const

/**
 * Light the `light_d<digit><segment>` meshes (and `light_colon`) of a 7-segment model from the
 * segment masks. Segments glow red scaled by `brightness`; unlit ones go dark.
 */
export function applySeg7Display(
  root: Group,
  state: ViewportSeg7VisualState | undefined,
  clonedMaterials: Material[],
): boolean {
  let matched = false
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    let lit: boolean
    const seg = /^light_d(\d+)(a|b|c|d|e|f|g|dp)$/.exec(obj.name)
    if (seg) {
      const digit = Number(seg[1])
      const bit = SEG7_SEGMENT_NAMES.indexOf(seg[2] as (typeof SEG7_SEGMENT_NAMES)[number])
      lit = !!state?.on && (((state.segments[digit] ?? 0) >> bit) & 1) === 1
    } else if (obj.name === 'light_colon') {
      lit = !!state?.on && state.colon
    } else {
      return
    }
    matched = true
    const level = lit ? 0.35 + 0.65 * Math.min(1, Math.max(0, state?.brightness ?? 1)) : 0
    const updateMat = (mat: Material): Material => {
      const target = cloneMaterialForOverride(mat, clonedMaterials)
      if (isEmissiveMaterial(target)) {
        if (lit) {
          target.emissive.set('#ff2a1a')
          target.emissiveIntensity = 0.4 + level * 3
        } else {
          target.emissive.set('#000000')
          target.emissiveIntensity = 0
        }
        target.needsUpdate = true
      }
      if (isColorMaterial(target)) {
        target.color.set(lit ? '#ff6a55' : '#3a1512')
        target.needsUpdate = true
      }
      return target
    }
    if (Array.isArray(obj.material)) obj.material = obj.material.map(updateMat)
    else obj.material = updateMat(obj.material)
  })
  return matched
}

/** Texture pixels per character cell horizontally (5 + 1 gap) and vertically (8 + 2 gap). */
const LCD_CELL_W = 6
const LCD_CELL_H = 10

const LCD_PALETTES: Readonly<
  Record<string, { bg: readonly number[]; off: readonly number[]; on: readonly number[] }>
> = {
  blue: { bg: [36, 74, 200], off: [32, 66, 184], on: [236, 242, 255] },
  green: { bg: [146, 186, 58], off: [132, 170, 50], on: [18, 38, 10] },
  yellow: { bg: [196, 188, 56], off: [180, 172, 48], on: [20, 24, 8] },
  white: { bg: [200, 204, 210], off: [186, 190, 196], on: [20, 24, 30] },
}
const LCD_UNLIT: readonly number[] = [34, 40, 38]
const LCD_UNLIT_PIXEL: readonly number[] = [28, 33, 31]

/**
 * Pixel image of an HD44780 LCD: `cols * 6 + 1` by `rows * 10 + 2` RGBA bytes, row 0 at the TOP of
 * the glass (first texture row, see the OLED). Shows glyphs, custom CGRAM
 * characters, the cursor underline and the blink block. Row 0 is the first texture row (v = 0, the
 * header side of the module, like the OLED).
 */
export function lcdFrameRgba(
  state: ViewportLcdVisualState,
  target?: Uint8Array,
): { width: number; height: number; rgba: Uint8Array } {
  const width = state.cols * LCD_CELL_W + 1
  const height = state.rows * LCD_CELL_H + 2
  const rgba =
    target && target.length === width * height * 4 ? target : new Uint8Array(width * height * 4)
  const palette = LCD_PALETTES[state.backlightColor] ?? LCD_PALETTES.blue!
  const bg = state.backlight ? palette.bg : LCD_UNLIT
  const contrast = Math.min(1, Math.max(0, state.contrast ?? 0.5))
  const mix = (from: readonly number[], to: readonly number[], t: number) =>
    from.map((v, i) => Math.round(v + (to[i]! - v) * t))
  const lit = state.backlight ? palette.on : LCD_UNLIT_PIXEL.map((v) => v + 14)
  const unlit = state.backlight ? palette.off : LCD_UNLIT_PIXEL
  // Like the real glass: too little contrast shows nothing, too much shows solid blocks.
  const on = mix(bg, lit, Math.min(1, contrast / 0.4))
  const off = mix(
    mix(bg, unlit, Math.min(1, contrast / 0.4)),
    lit,
    Math.max(0, contrast - 0.6) / 0.4,
  )

  const put = (x: number, y: number, rgb: readonly number[]) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return
    const o = (y * width + x) * 4
    rgba[o] = rgb[0]!
    rgba[o + 1] = rgb[1]!
    rgba[o + 2] = rgb[2]!
    rgba[o + 3] = 255
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) put(x, y, bg)
  if (!state.displayOn) return { width, height, rgba }

  for (let r = 0; r < state.rows; r++) {
    for (let c = 0; c < state.cols; c++) {
      const glyph = lcdGlyphRows(state.chars[r * state.cols + c] ?? 0x20, state.cgram)
      const ox = 1 + c * LCD_CELL_W
      const oy = 1 + r * LCD_CELL_H
      for (let gy = 0; gy < 8; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          put(ox + gx, oy + gy, ((glyph[gy]! >> (4 - gx)) & 1) === 1 ? on : off)
        }
      }
    }
  }
  const cur = state.cursor
  if (cur && cur.col < state.cols && cur.row < state.rows) {
    const ox = 1 + cur.col * LCD_CELL_W
    const oy = 1 + cur.row * LCD_CELL_H
    if (state.blinkOn) {
      for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 5; gx++) put(ox + gx, oy + gy, on)
    } else if (state.cursorOn) {
      for (let gx = 0; gx < 5; gx++) put(ox + gx, oy + 7, on)
    }
  }
  return { width, height, rgba }
}

/** Render an HD44780 LCD live onto the `screen` (`M_Screen`) mesh through a DataTexture. */
export function applyLcdScreen(
  root: Group,
  state: ViewportLcdVisualState | undefined,
  clonedMaterials: Material[],
  ownedTextures: Texture[],
): boolean {
  let screenMesh: Mesh | null = null
  root.traverse((obj) => {
    if (screenMesh || !(obj instanceof Mesh) || !obj.material) return
    if (
      obj.name === OLED_SCREEN_MESH_NAME ||
      (!Array.isArray(obj.material) && obj.material.name === OLED_SCREEN_MATERIAL_NAME)
    ) {
      screenMesh = obj
    }
  })
  if (!screenMesh) return false

  const mesh = screenMesh as Mesh
  const effective: ViewportLcdVisualState = state ?? {
    cols: 16,
    rows: 2,
    chars: new Uint8Array(32).fill(0x20),
    cgram: new Uint8Array(64),
    displayOn: false,
    cursorOn: false,
    blinkOn: false,
    cursor: null,
    backlight: false,
    backlightColor: 'blue',
  }
  const frame = lcdFrameRgba(effective)
  let tex = mesh.userData.cirkuLcdTexture as DataTexture | undefined
  if (!tex || tex.image.width !== frame.width || tex.image.height !== frame.height) {
    tex = new DataTexture(frame.rgba, frame.width, frame.height, RGBAFormat, UnsignedByteType)
    tex.magFilter = NearestFilter
    tex.minFilter = NearestFilter
    tex.colorSpace = SRGBColorSpace
    tex.generateMipmaps = false
    mesh.userData.cirkuLcdTexture = tex
    ownedTextures.push(tex)
  } else {
    ;(tex.image.data as Uint8Array).set(frame.rgba)
  }
  tex.needsUpdate = true

  const updateMat = (mat: Material): Material => {
    const target = cloneMaterialForOverride(mat, clonedMaterials)
    if (target instanceof MeshStandardMaterial || target instanceof MeshBasicMaterial) {
      target.map = tex
      if (target instanceof MeshStandardMaterial) {
        target.emissive.set('#ffffff')
        target.emissiveMap = tex
        target.emissiveIntensity = effective.backlight ? 0.9 : 0.04
        target.roughness = 0.3
      }
      target.needsUpdate = true
    }
    return target
  }
  if (Array.isArray(mesh.material)) mesh.material = mesh.material.map(updateMat)
  else mesh.material = updateMat(mesh.material)
  return true
}

/** Slide a solenoid's `anim_latch` along its +X axis: `position` 0 = extended, 1 = retracted by 8 mm. */
export function applySolenoidLatch(root: Group, position: number | undefined): boolean {
  const latch = root.getObjectByName('anim_latch')
  if (!latch) return false
  if (typeof latch.userData.cirkuRestX !== 'number') latch.userData.cirkuRestX = latch.position.x
  const t = Math.min(1, Math.max(0, Number.isFinite(position) ? position! : 0))
  latch.position.x = (latch.userData.cirkuRestX as number) - 0.008 * t
  return true
}

export const FLOAT_SWITCH_PART_ID = 'float_switch'

/** Slides the float of a float switch: up while the water carries it, 6 mm lower when it hangs. */
export function applyFloatLevel(root: Group, up: boolean | undefined): boolean {
  const float = root.getObjectByName('anim_float')
  if (!float) return false
  if (typeof float.userData.cirkuRestY !== 'number') float.userData.cirkuRestY = float.position.y
  float.position.y = (float.userData.cirkuRestY as number) - (up === false ? 0.006 : 0)
  return true
}

/** Seen speed of a motor at its rated speed (rad/s): slow enough to read as spinning, not as a blur. */
export const MOTOR_FULL_SPEED_RAD_PER_S = Math.PI * 6

/**
 * Set the rotation of a spinning part's animated node: `anim_rotor` (fan, around Y), `anim_shaft`
 * (small motor, around X) or `anim_wheel` (TT motor wheel, around Z).
 */
export function applyMotorAngle(root: Group, angleRad: number, speed = 1): boolean {
  const rotor = root.getObjectByName('anim_rotor')
  if (rotor) {
    rotor.rotation.y = angleRad
    return true
  }
  const shaft = root.getObjectByName('anim_shaft')
  if (shaft) {
    ensureShaftMarker(shaft)
    shaft.rotation.x = angleRad
    return true
  }
  const wheel = root.getObjectByName('anim_wheel')
  if (wheel) {
    wheel.rotation.z = angleRad
    return true
  }
  // A pump has no moving node in its model: it hums (the body shakes a fraction of a millimetre).
  const pump = root.getObjectByName('part_pump_mini') ? root.getObjectByName('body') : null
  if (pump) {
    if (typeof pump.userData.cirkuRestY !== 'number') pump.userData.cirkuRestY = pump.position.y
    const rest = pump.userData.cirkuRestY as number
    pump.position.y =
      rest + (speed === 0 ? 0 : 0.0003 * Math.min(1, Math.abs(speed)) * Math.sin(angleRad * 9))
    return true
  }
  return false
}

/** Name of the flag added to a bare motor shaft so its rotation can be seen. */
export const MOTOR_SHAFT_MARKER_NAME = 'cirku-shaft-marker'

/** A 2 mm round shaft turning shows nothing: give it a small flat paddle (once). */
function ensureShaftMarker(shaft: Object3D): void {
  if (shaft.getObjectByName(MOTOR_SHAFT_MARKER_NAME)) return
  const marker = new Mesh(
    new BoxGeometry(0.005, 0.0075, 0.0008),
    new MeshStandardMaterial({ color: '#f97316', roughness: 0.6 }),
  )
  marker.name = MOTOR_SHAFT_MARKER_NAME
  marker.position.set(0.0045, 0.0045, 0)
  marker.raycast = NOOP_RAYCAST
  shaft.add(marker)
}

/** Bounds of the part's meshes in `root`'s own space, wherever the part stands in the scene. */
function localMeshBox(root: Object3D): Box3 {
  root.updateWorldMatrix(true, true)
  const toLocal = new Matrix4().copy(root.matrixWorld).invert()
  const box = new Box3()
  root.traverse((obj) => {
    if (!(obj instanceof Mesh)) return
    const geometry = obj.geometry as BufferGeometry
    if (!geometry.boundingBox) geometry.computeBoundingBox()
    const meshToRoot = new Matrix4().multiplyMatrices(toLocal, obj.matrixWorld)
    box.union(new Box3().copy(geometry.boundingBox!).applyMatrix4(meshToRoot))
  })
  return box
}

export const SOUND_RINGS_NAME = 'cirku-sound-rings'

/**
 * Buzzer feedback: while it sounds, three rings grow out of the top of the part and fade, faster
 * for a higher pitch and brighter for a louder tone. `timeS` is a running clock (seconds).
 */
export function applySoundRings(
  root: Group,
  state: { active: boolean; volume: number; frequencyHz: number } | undefined,
  timeS: number,
): boolean {
  let rings = root.getObjectByName(SOUND_RINGS_NAME) as Group | undefined
  if (!state?.active) {
    if (rings) rings.visible = false
    return rings !== undefined
  }
  if (!rings) {
    rings = new Group()
    rings.name = SOUND_RINGS_NAME
    const top = localMeshBox(root)
    const cx = (top.min.x + top.max.x) / 2
    const cz = (top.min.z + top.max.z) / 2
    rings.position.set(cx, top.max.y + 0.002, cz)
    for (let i = 0; i < 3; i++) {
      const ring = new Mesh(
        new RingGeometry(0.006, 0.0072, 32),
        new MeshBasicMaterial({
          color: '#fde68a',
          transparent: true,
          opacity: 0,
          blending: AdditiveBlending,
          depthWrite: false,
          side: DoubleSide,
        }),
      )
      ring.rotation.x = -Math.PI / 2
      ring.raycast = NOOP_RAYCAST
      rings.add(ring)
    }
    root.add(rings)
  }
  rings.visible = true
  const speed = 1.2 + Math.min(1, Math.max(0, state.frequencyHz / 4000)) * 1.8
  const loud = 0.35 + 0.65 * Math.min(1, Math.max(0, state.volume))
  rings.children.forEach((child, i) => {
    const phase = (timeS * speed + i / 3) % 1
    child.scale.setScalar(1 + phase * 2.4)
    const mat = (child as Mesh).material as MeshBasicMaterial
    mat.opacity = (1 - phase) * 0.7 * loud
  })
  return true
}

/**
 * Light an RGB LED from its three die brightnesses (`[0, 1]` each): every `light_r` / `light_g` /
 * `light_b` die glows in its own colour and the lens and halo take the mixed colour.
 */
export function applyRgbLed(
  root: Group,
  state: { r: number; g: number; b: number } | undefined,
  clonedMaterials: Material[],
): boolean {
  const level = { r: state?.r ?? 0, g: state?.g ?? 0, b: state?.b ?? 0 }
  const dieColor = { r: '#ff2a1a', g: '#22e05a', b: '#3b6cff' } as const
  let matched = false
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    const m = /^light_([rgb])$/.exec(obj.name)
    if (!m) return
    const ch = m[1] as 'r' | 'g' | 'b'
    matched = true
    const v = Math.min(1, Math.max(0, level[ch]))
    const updateMat = (mat: Material): Material => {
      const target = cloneMaterialForOverride(mat, clonedMaterials)
      if (isEmissiveMaterial(target)) {
        if (v > 0.005) {
          target.emissive.set(dieColor[ch])
          target.emissiveIntensity = 0.6 + v * 3
        } else {
          target.emissive.set('#000000')
          target.emissiveIntensity = 0
        }
        target.needsUpdate = true
      }
      return target
    }
    if (Array.isArray(obj.material)) obj.material = obj.material.map(updateMat)
    else obj.material = updateMat(obj.material)
  })
  if (matched) {
    const peak = Math.max(level.r, level.g, level.b)
    const mix = (v: number) =>
      Math.round(255 * (peak > 0 ? Math.min(1, v / peak) : 0))
        .toString(16)
        .padStart(2, '0')
    applyLedGlow(root, `#${mix(level.r)}${mix(level.g)}${mix(level.b)}`, peak, clonedMaterials)
  }
  return matched
}

/** Update per-pixel RGB colours and emission on NeoPixel `light_px0..light_px{N-1}` meshes. */
export function applyNeoPixelColors(
  root: Group,
  state: ViewportNeoPixelVisualState | undefined,
  clonedMaterials: Material[],
): boolean {
  let matched = false
  const pixelsRgb = state?.pixelsRgb
  const pixelCount = state?.pixelCount ?? 0

  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    const nameMatch = /^light_px(\d+)$/.exec(obj.name)
    let idx = nameMatch ? Number(nameMatch[1]) : -1
    if (idx < 0 && !Array.isArray(obj.material)) {
      const matMatch = /^M_Emit_px(\d+)$/.exec(obj.material.name)
      if (matMatch) idx = Number(matMatch[1])
    }
    if (idx < 0) return
    matched = true

    const r = pixelsRgb && idx < pixelCount ? (pixelsRgb[idx * 3] ?? 0) : 0
    const g = pixelsRgb && idx < pixelCount ? (pixelsRgb[idx * 3 + 1] ?? 0) : 0
    const b = pixelsRgb && idx < pixelCount ? (pixelsRgb[idx * 3 + 2] ?? 0) : 0
    const maxCh = Math.max(r, g, b)

    const updateMat = (mat: Material): Material => {
      const target = cloneMaterialForOverride(mat, clonedMaterials)
      if (isEmissiveMaterial(target)) {
        if (maxCh > 0) {
          target.emissive.setRGB(r / 255, g / 255, b / 255)
          target.emissiveIntensity = 0.8 + (maxCh / 255) * 2.6
        } else {
          target.emissive.set('#000000')
          target.emissiveIntensity = 0
        }
        target.needsUpdate = true
      }
      if (isColorMaterial(target)) {
        if (maxCh > 0) {
          target.color.setRGB(0.2 + (r / 255) * 0.8, 0.2 + (g / 255) * 0.8, 0.2 + (b / 255) * 0.8)
        } else {
          target.color.set('#e4e4e7')
        }
        target.needsUpdate = true
      }
      return target
    }

    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(updateMat)
    } else {
      obj.material = updateMat(obj.material)
    }
  })

  return matched
}

/** Normal (orange) vs occupied/refused (red) colours for the 3D pin highlight marker. */
export const PIN_HIGHLIGHT_NORMAL_CORE = '#e0501f'
export const PIN_HIGHLIGHT_NORMAL_HALO = '#ffffff'
export const PIN_HIGHLIGHT_OCCUPIED_CORE = '#dc2626'
export const PIN_HIGHLIGHT_OCCUPIED_HALO = '#fca5a5'

/** Depress or release a tactile push-button's `ctrl_cap` node in 3D. */
export function applyButtonCapState(root: Group, pressed: boolean): void {
  const cap = root.getObjectByName('ctrl_cap')
  if (!cap) return
  if (typeof cap.userData.cirkuRestY !== 'number') {
    cap.userData.cirkuRestY = cap.position.y
  }
  const restY = cap.userData.cirkuRestY as number
  cap.position.y = pressed ? restY - 0.001 : restY
}

/** Rotate a potentiometer's `ctrl_knob` or `ctrl_screw` node according to `ratio` in `[0, 1]`. */
export function applyPotKnobState(root: Group, ratio: number): void {
  const knob = root.getObjectByName('ctrl_knob') ?? root.getObjectByName('ctrl_screw')
  if (!knob) return
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0.5))
  const spanDeg = knob.name === 'ctrl_screw' ? 260 : 270
  const rad = ((clamped - 0.5) * spanDeg * Math.PI) / 180
  knob.rotation.y = -rad
}

/**
 * Animate an SPDT switch's `ctrl_lever` node (`switch_toggle` tilts ±20° around Z;
 * `switch_slide` slides along X toward `pin_A` or `pin_B`).
 */
export function applySwitchLeverState(root: Group, partId: string, position: 0 | 1): void {
  const lever = root.getObjectByName('ctrl_lever')
  if (!lever) return
  if (partId === 'switch_slide') {
    if (typeof lever.userData.cirkuRestX !== 'number') {
      lever.userData.cirkuRestX = lever.position.x
    }
    const restX = lever.userData.cirkuRestX as number
    lever.position.x = position === 0 ? restX - 0.0018 : restX + 0.0018
  } else {
    const deg = position === 0 ? 20 : -20
    lever.rotation.z = (deg * Math.PI) / 180
  }
}

/** Slide each rocker (`ctrl_sw1`..`ctrl_sw4`) of a 4-way DIP switch along Z according to ON/OFF state. */
export function applyDipSwitchState(root: Group, states: readonly boolean[]): void {
  for (let i = 0; i < 4; i++) {
    const sw = root.getObjectByName(`ctrl_sw${i + 1}`)
    if (!sw) continue
    if (typeof sw.userData.cirkuRestZ !== 'number') {
      sw.userData.cirkuRestZ = sw.position.z
    }
    const restZ = sw.userData.cirkuRestZ as number
    sw.position.z = states[i] ? restZ - 0.0032 : restZ
  }
}

const KEYPAD_KEY_TO_NODE: Readonly<Record<string, string>> = {
  '*': 'ctrl_key_star',
  '#': 'ctrl_key_hash',
  // The RESET button of the LCD keypad shield.
  RST: 'ctrl_reset',
}

const KEYPAD_NODE_TO_KEY: Readonly<Record<string, string>> = {
  ctrl_key_star: '*',
  ctrl_key_hash: '#',
  ctrl_reset: 'RST',
}

/** Depress pressed keys on a keypad (`ctrl_key_*`; `ctrl_reset` on the LCD keypad shield). */
export function applyKeypadState(root: Group, pressedKeys: readonly string[]): void {
  const pressedNodes = new Set(pressedKeys.map((k) => KEYPAD_KEY_TO_NODE[k] ?? `ctrl_key_${k}`))
  root.traverse((obj) => {
    if (!obj.name.startsWith('ctrl_key_') && obj.name !== 'ctrl_reset') return
    if (typeof obj.userData.cirkuRestY !== 'number') {
      obj.userData.cirkuRestY = obj.position.y
    }
    const restY = obj.userData.cirkuRestY as number
    obj.position.y = pressedNodes.has(obj.name) ? restY - 0.00045 : restY
  })
}

const IR_KEY_TO_NODE: Readonly<Record<string, string>> = {
  'CH-': 'ctrl_key_ch_minus',
  CH: 'ctrl_key_ch',
  'CH+': 'ctrl_key_ch_plus',
  '|<<': 'ctrl_key_prev',
  '>>|': 'ctrl_key_next',
  '>||': 'ctrl_key_play',
  '-': 'ctrl_key_vol_minus',
  '+': 'ctrl_key_vol_plus',
  EQ: 'ctrl_key_eq',
  '100+': 'ctrl_key_100_plus',
  '200+': 'ctrl_key_200_plus',
}

const IR_NODE_TO_KEY: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(IR_KEY_TO_NODE).map(([k, v]) => [v, k]),
)

/** Depress the active key on an IR remote (`ir_remote_21`). */
export function applyIrRemoteState(root: Group, pressedKey: string | null): void {
  const activeNode =
    pressedKey !== null ? (IR_KEY_TO_NODE[pressedKey] ?? `ctrl_key_${pressedKey}`) : null
  root.traverse((obj) => {
    if (!obj.name.startsWith('ctrl_key_')) return
    if (typeof obj.userData.cirkuRestY !== 'number') {
      obj.userData.cirkuRestY = obj.position.y
    }
    const restY = obj.userData.cirkuRestY as number
    obj.position.y = obj.name === activeNode ? restY - 0.0005 : restY
  })
}

/** Illuminate or darken the `light_out` / `M_Emit_out` LED on a TTP223 touch sensor. */
export function applyTouchSensorState(
  root: Group,
  lit: boolean,
  clonedMaterials: Material[],
): void {
  root.traverse((obj) => {
    if (!(obj instanceof Mesh) || !obj.material) return
    const isOutMesh = obj.name === 'light_out'
    const updateMat = (mat: Material): Material => {
      if (!isOutMesh && mat.name !== 'M_Emit_out') return mat
      const target = cloneMaterialForOverride(mat, clonedMaterials)
      if (isEmissiveMaterial(target)) {
        if (lit) {
          target.emissive.set('#ef4444')
          target.emissiveIntensity = 1.8
        } else {
          target.emissive.set('#000000')
          target.emissiveIntensity = 0
        }
        target.needsUpdate = true
      }
      return target
    }
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(updateMat)
    } else {
      obj.material = updateMat(obj.material)
    }
  })
}

/** Walk up from a raycast hit object to find a DIP switch pole index (`0..3`), or `null`. */
export function findDipSwitchIndex(obj: Object3D | null): number | null {
  let cur: Object3D | null = obj
  while (cur) {
    const m = /^ctrl_sw(\d+)$/.exec(cur.name)
    if (m) return parseInt(m[1]!, 10) - 1
    cur = cur.parent
  }
  return null
}

/** Walk up from a raycast hit object to find a 4x4 keypad key label (e.g. `'5'`, `'*'`, `'#'`). */
export function findKeypadKey(obj: Object3D | null): string | null {
  let cur: Object3D | null = obj
  while (cur) {
    if (cur.name === 'ctrl_reset') return 'RST'
    if (cur.name.startsWith('ctrl_key_')) {
      return KEYPAD_NODE_TO_KEY[cur.name] ?? cur.name.slice('ctrl_key_'.length)
    }
    cur = cur.parent
  }
  return null
}

/** Walk up from a raycast hit object to find an IR remote 21-key label (e.g. `'CH+'`, `'0'`). */
export function findIrRemoteKey(obj: Object3D | null): string | null {
  let cur: Object3D | null = obj
  while (cur) {
    if (cur.name.startsWith('ctrl_key_')) {
      return IR_NODE_TO_KEY[cur.name] ?? cur.name.slice('ctrl_key_'.length)
    }
    cur = cur.parent
  }
  return null
}

/** High-contrast pin highlight marker positioned on `pin_<id>` GLB nodes when hovering a pin row. */
export function createPinHighlightMarker(): Group {
  const group = new Group()
  group.name = 'cirku-pin-highlight'
  group.visible = false

  const haloGeo = new SphereGeometry(0.0028, 16, 16)
  const haloMat = new MeshBasicMaterial({
    color: PIN_HIGHLIGHT_NORMAL_HALO,
    transparent: true,
    opacity: 0.7,
    depthTest: false,
    depthWrite: false,
  })
  const halo = new Mesh(haloGeo, haloMat)
  halo.name = 'cirku-pin-highlight-halo'
  halo.renderOrder = 11
  halo.raycast = NOOP_RAYCAST
  group.add(halo)

  const coreGeo = new SphereGeometry(0.0017, 16, 16)
  const coreMat = new MeshBasicMaterial({
    color: PIN_HIGHLIGHT_NORMAL_CORE,
    depthTest: false,
    depthWrite: false,
  })
  const core = new Mesh(coreGeo, coreMat)
  core.name = 'cirku-pin-highlight-core'
  core.renderOrder = 12
  core.raycast = NOOP_RAYCAST
  group.add(core)

  return group
}

/** Toggle the pin highlight marker between normal orange and occupied/invalid red (step 3.0). */
export function setPinHighlightOccupied(marker: Group, occupied: boolean): void {
  const core = marker.getObjectByName('cirku-pin-highlight-core')
  const halo = marker.getObjectByName('cirku-pin-highlight-halo')
  if (core instanceof Mesh && core.material instanceof MeshBasicMaterial) {
    core.material.color.set(occupied ? PIN_HIGHLIGHT_OCCUPIED_CORE : PIN_HIGHLIGHT_NORMAL_CORE)
    core.material.needsUpdate = true
  }
  if (halo instanceof Mesh && halo.material instanceof MeshBasicMaterial) {
    halo.material.color.set(occupied ? PIN_HIGHLIGHT_OCCUPIED_HALO : PIN_HIGHLIGHT_NORMAL_HALO)
    halo.material.needsUpdate = true
  }
}

export function boundsFromStandInSize(size: Vec3): ModelBounds {
  const [w, h, d] = size
  return {
    min: [-w / 2, 0, -d / 2],
    max: [w / 2, h, d / 2],
    size: [w, h, d],
    center: [0, h / 2, 0],
  }
}

/** Light grey stand-in box shown while a GLB model is loading in the background. */
export function createLoadingStandIn(size: Vec3, partInstanceId?: string): Group {
  const [w, h, d] = size
  const group = new Group()
  const geometry = new BoxGeometry(w, h, d)
  const material = new MeshStandardMaterial({
    color: '#d4d4d8',
    roughness: 0.75,
    metalness: 0.05,
    transparent: true,
    opacity: 0.85,
  })
  const mesh = new Mesh(geometry, material)
  mesh.position.set(0, h / 2, 0)
  mesh.castShadow = true
  mesh.receiveShadow = true
  if (partInstanceId) {
    mesh.userData.isPartMesh = true
    mesh.userData.partInstanceId = partInstanceId
  } else {
    mesh.raycast = NOOP_RAYCAST
  }
  group.add(mesh)
  return group
}

/** Red-outlined stand-in box shown when a part's GLB model fails to load. */
export function createErrorStandIn(size: Vec3, partInstanceId: string): Group {
  const [w, h, d] = size
  const group = new Group()
  const boxGeo = new BoxGeometry(w, h, d)
  const fillMat = new MeshStandardMaterial({
    color: '#fecaca',
    roughness: 0.7,
    metalness: 0,
    transparent: true,
    opacity: 0.55,
  })
  const mesh = new Mesh(boxGeo, fillMat)
  mesh.position.set(0, h / 2, 0)
  mesh.userData.isPartMesh = true
  mesh.userData.partInstanceId = partInstanceId
  group.add(mesh)

  const edgesGeo = new EdgesGeometry(boxGeo)
  const edgesMat = new LineBasicMaterial({ color: '#dc2626' })
  const edges = new LineSegments(edgesGeo, edgesMat)
  edges.position.set(0, h / 2, 0)
  edges.raycast = NOOP_RAYCAST
  group.add(edges)
  return group
}

/** Crisp bounding wireframe outline for selected (orange) or hovered (thin grey) parts. */
export function createOutlineBox(
  bounds: ModelBounds,
  color: string,
  opacity = 0.95,
  padding = 0.0016,
): LineSegments {
  const sx = bounds.size[0] + padding * 2
  const sy = bounds.size[1] + padding * 2
  const sz = bounds.size[2] + padding * 2
  const boxGeo = new BoxGeometry(sx, sy, sz)
  const edgesGeo = new EdgesGeometry(boxGeo)
  boxGeo.dispose()

  const material = new LineBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
  })
  const outline = new LineSegments(edgesGeo, material)
  outline.position.set(bounds.center[0], bounds.center[1], bounds.center[2])
  outline.renderOrder = 4
  outline.raycast = NOOP_RAYCAST
  return outline
}

/** Orange landing footprint rectangle (fill + dashed border) drawn on the seating surface. */
export function createLandingFootprint(bounds: ModelBounds, padding = 0.002): Group {
  const group = new Group()
  const w = Math.max(bounds.size[0] + padding * 2, 0.008)
  const d = Math.max(bounds.size[2] + padding * 2, 0.008)
  const cx = bounds.center[0]
  const cz = bounds.center[2]

  const fillGeo = new PlaneGeometry(w, d)
  const fillMat = new MeshBasicMaterial({
    color: '#e0501f',
    transparent: true,
    opacity: 0.18,
    depthWrite: false,
    side: DoubleSide,
  })
  const fill = new Mesh(fillGeo, fillMat)
  fill.rotation.x = -Math.PI / 2
  fill.position.set(cx, 0.0005, cz)
  fill.renderOrder = 3
  fill.raycast = NOOP_RAYCAST
  group.add(fill)

  const hw = w / 2
  const hd = d / 2
  const borderGeo = new BufferGeometry()
  borderGeo.setAttribute(
    'position',
    new Float32BufferAttribute(
      [
        cx - hw,
        0.0008,
        cz - hd,
        cx + hw,
        0.0008,
        cz - hd,
        cx + hw,
        0.0008,
        cz + hd,
        cx - hw,
        0.0008,
        cz + hd,
        cx - hw,
        0.0008,
        cz - hd,
      ],
      3,
    ),
  )
  const borderMat = new LineDashedMaterial({
    color: '#e0501f',
    dashSize: 0.003,
    gapSize: 0.002,
    transparent: true,
    opacity: 0.9,
  })
  const border = new Line(borderGeo, borderMat)
  border.computeLineDistances()
  border.renderOrder = 4
  border.raycast = NOOP_RAYCAST
  group.add(border)

  return group
}

/** Dispose all geometries and materials owned by a procedural visual helper group. */
export function disposeOwnedVisual(root: Group | LineSegments): void {
  root.traverse((obj) => {
    if (obj instanceof Mesh || obj instanceof LineSegments || obj instanceof Line) {
      obj.geometry.dispose()
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) m.dispose()
      } else {
        obj.material.dispose()
      }
    }
  })
}
