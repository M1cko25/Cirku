import {
  CanvasTexture,
  Color,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  SRGBColorSpace,
  type Texture,
} from 'three'
import type { BenchSupplyControl, ViewportBenchSupplyState } from './camera'

/** Mesh names in the `bench_psu` GLB (tools/blender/cirku_parts/power.py). */
export const BENCH_SUPPLY_SCREEN_V = 'screen_v'
export const BENCH_SUPPLY_SCREEN_A = 'screen_a'
const CONTROL_NODES: Readonly<Record<string, BenchSupplyControl>> = {
  ctrl_voltage: 'voltage',
  ctrl_current: 'current',
  ctrl_output: 'output',
}
const LIGHTS: ReadonlyArray<{
  readonly name: string
  readonly color: string
  readonly isLit: (s: ViewportBenchSupplyState) => boolean
}> = [
  { name: 'light_cv', color: '#22c55e', isLit: (s) => s.mode === 'cv' },
  { name: 'light_cc', color: '#ff2a1a', isLit: (s) => s.mode === 'cc' },
  { name: 'light_output', color: '#ffb020', isLit: (s) => s.outputOn },
]
/** Knob travel in radians (270 degrees, pointer up at the middle). */
const KNOB_SPAN_RAD = (270 * Math.PI) / 180

const SEG_LIT = '#ff2a1a'
const SEG_DIM = '#2c0805'
const SEG_BG = '#0c0202'

/** Segments a-g lit for each glyph. */
const GLYPHS: Readonly<Record<string, string>> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
  ' ': '',
}

/** Volts for a 4-digit display with 2 decimals, e.g. `5` -> `05.00`, clamped to `0..99.99`. */
export function formatSevenSegVolts(volts: number): string {
  const v = Math.min(99.99, Math.max(0, Number.isFinite(volts) ? volts : 0))
  return v.toFixed(2).padStart(5, '0')
}

/** Amps for a 4-digit display with 3 decimals, e.g. `1` -> `1.000`, clamped to `0..9.999`. */
export function formatSevenSegAmps(amps: number): string {
  const a = Math.min(9.999, Math.max(0, Number.isFinite(amps) ? amps : 0))
  return a.toFixed(3)
}

export interface SevenSegCell {
  readonly segments: string
  readonly dp: boolean
}

/** Split display text into digit cells; a `.` lights the decimal point of the digit before it. */
export function sevenSegCells(text: string): SevenSegCell[] {
  const cells: { segments: string; dp: boolean }[] = []
  for (const ch of text) {
    if (ch === '.') {
      const last = cells[cells.length - 1]
      if (last) last.dp = true
      else cells.push({ segments: '', dp: true })
      continue
    }
    cells.push({ segments: GLYPHS[ch] ?? '', dp: false })
  }
  return cells
}

/** Draw red 7-segment digits (unlit segments faintly visible) across the whole canvas. */
export function drawSevenSegment(
  ctx: CanvasRenderingContext2D,
  text: string,
  width: number,
  height: number,
): void {
  const cells = sevenSegCells(text)
  ctx.fillStyle = SEG_BG
  ctx.fillRect(0, 0, width, height)
  const n = Math.max(1, cells.length)
  const cellW = width / n
  const digitH = height * 0.78
  const digitW = Math.min(cellW * 0.62, digitH * 0.55)
  const t = digitH * 0.12
  const top = (height - digitH) / 2
  cells.forEach((cell, i) => {
    const x0 = i * cellW + (cellW - digitW) / 2 - cellW * 0.06
    const y0 = top
    const half = digitH / 2
    const rects: Record<string, [number, number, number, number]> = {
      a: [x0 + t, y0, digitW - 2 * t, t],
      g: [x0 + t, y0 + half - t / 2, digitW - 2 * t, t],
      d: [x0 + t, y0 + digitH - t, digitW - 2 * t, t],
      f: [x0, y0 + t * 0.7, t, half - t],
      b: [x0 + digitW - t, y0 + t * 0.7, t, half - t],
      e: [x0, y0 + half + t * 0.3, t, half - t],
      c: [x0 + digitW - t, y0 + half + t * 0.3, t, half - t],
    }
    for (const [seg, [x, y, w, h]] of Object.entries(rects)) {
      ctx.fillStyle = cell.segments.includes(seg) ? SEG_LIT : SEG_DIM
      ctx.fillRect(x, y, w, h)
    }
    ctx.fillStyle = cell.dp ? SEG_LIT : SEG_DIM
    ctx.fillRect(x0 + digitW + t * 0.6, y0 + digitH - t, t, t)
  })
}

function cloneOnce(mat: Material, cloned: Material[]): Material {
  if (mat.userData.cirkuTintCloned) return mat
  const next = mat.clone()
  next.userData.cirkuTintCloned = true
  cloned.push(next)
  return next
}

function updateMaterials(mesh: Mesh, fn: (mat: Material) => Material): void {
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(fn) : fn(mesh.material)
}

function applyScreen(
  mesh: Mesh,
  text: string,
  clonedMaterials: Material[],
  ownedTextures: Texture[],
): void {
  if (typeof document === 'undefined') return
  let tex = mesh.userData.cirkuSevenSegTexture as CanvasTexture | undefined
  if (!tex) {
    const canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 72
    tex = new CanvasTexture(canvas)
    tex.colorSpace = SRGBColorSpace
    // glTF UVs have v pointing down (GLTFLoader textures use flipY = false).
    tex.flipY = false
    mesh.userData.cirkuSevenSegTexture = tex
    ownedTextures.push(tex)
  }
  if (mesh.userData.cirkuSevenSegText === text) return
  mesh.userData.cirkuSevenSegText = text
  const canvas = tex.image as HTMLCanvasElement
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  drawSevenSegment(ctx, text, canvas.width, canvas.height)
  tex.needsUpdate = true
  const texture = tex
  updateMaterials(mesh, (mat) => {
    const target = cloneOnce(mat, clonedMaterials)
    if (target instanceof MeshStandardMaterial || target instanceof MeshBasicMaterial) {
      if (target.map !== texture) {
        target.map = texture
        if (target instanceof MeshStandardMaterial) {
          target.emissive = new Color('#ffffff')
          target.emissiveMap = texture
          target.emissiveIntensity = 1.2
        }
        target.needsUpdate = true
      }
    }
    return target
  })
}

function applyLight(mesh: Mesh, color: string, lit: boolean, clonedMaterials: Material[]): void {
  updateMaterials(mesh, (mat) => {
    const target = cloneOnce(mat, clonedMaterials)
    if (target instanceof MeshStandardMaterial) {
      target.emissive.set(lit ? color : '#000000')
      target.emissiveIntensity = lit ? 2.4 : 0
      target.needsUpdate = true
    }
    return target
  })
}

/**
 * Draw the V / A readouts, light CV / CC / OUTPUT and turn the VOLTAGE / CURRENT knobs of a
 * `bench_psu` model. Returns false when the model has no bench supply nodes.
 */
export function applyBenchSupplyVisual(
  root: Object3D,
  state: ViewportBenchSupplyState | undefined,
  clonedMaterials: Material[],
  ownedTextures: Texture[],
): boolean {
  if (!state) return false
  let found = false
  root.traverse((obj) => {
    if (obj.name === 'ctrl_voltage' || obj.name === 'ctrl_current') {
      found = true
      const ratio = obj.name === 'ctrl_voltage' ? state.voltageKnob : state.currentKnob
      const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0))
      // The panel faces +Z, so clockwise as seen from the front is a negative Z rotation.
      obj.rotation.z = -(clamped - 0.5) * KNOB_SPAN_RAD
      return
    }
    if (!(obj instanceof Mesh) || !obj.material) return
    if (obj.name === BENCH_SUPPLY_SCREEN_V || obj.name === BENCH_SUPPLY_SCREEN_A) {
      found = true
      const text = obj.name === BENCH_SUPPLY_SCREEN_V ? state.voltageText : state.currentText
      applyScreen(obj, text, clonedMaterials, ownedTextures)
      return
    }
    const light = LIGHTS.find((l) => l.name === obj.name)
    if (light) {
      found = true
      applyLight(obj, light.color, light.isLit(state), clonedMaterials)
    }
  })
  return found
}

/** Which bench supply control (if any) an intersected object belongs to. */
export function findBenchSupplyControl(object: Object3D | null): BenchSupplyControl | null {
  let cur: Object3D | null = object
  while (cur) {
    const control = CONTROL_NODES[cur.name]
    if (control) return control
    cur = cur.parent
  }
  return null
}
