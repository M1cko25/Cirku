import type { Vec3 } from './camera'

/*
 * Light model-import helpers and types, safe for the main thread. The conversion pipeline lives
 * in `modelImport.ts` and is only loaded in the import worker (or lazily in tests): it pulls in
 * `@gltf-transform/functions` → `ndarray-ops`, which calls `Function(...)` at load time and is
 * blocked by the app CSP.
 */

export type ImportSourceFormat = 'glb' | 'gltf' | 'obj' | 'stl'
export type ImportUnitScale = 'mm' | 'cm' | 'm' | 'in'
export type ImportModelRole = 'room' | 'obstacle' | 'prop'
export type ModelImportStage = 'reading' | 'parsing' | 'normalizing' | 'compressing' | 'done'

/** Triangle count threshold above which Cirku warns that a model may slow the 3D scene. */
export const MODEL_TRIANGLE_BUDGET_WARNING = 50_000

/** Multiplier converting one source unit to metres (ADR-006). */
export const UNIT_TO_METRES: Record<ImportUnitScale, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  in: 0.0254,
}

export interface ModelImportWarning {
  code: 'high_triangles' | 'missing_units' | 'compression_skipped'
  message: string
}

export interface ImportedColliderBox {
  id: string
  min: Vec3
  max: Vec3
  kind: string
}

export interface ModelImportOptions {
  fileName: string
  bytes: Uint8Array
  /** Unit scale applied to geometry (required/prompted for STL & OBJ; defaults to `'m'` for glTF/GLB). */
  unitScale?: ImportUnitScale
  /** Extra uniform scale multiplier applied on top of `unitScale` (default: `1`). */
  extraScale?: number
  /** Euler XYZ orientation adjustment in degrees (e.g. `[-90, 0, 0]` for Z-up models). */
  orientationDeg?: Vec3
  /** Apply meshopt compression via `@gltf-transform/functions` + `meshoptimizer` (default: `true`). */
  compress?: boolean
  /** Optional progress callback for Web Worker UI feedback. */
  onProgress?: (stage: ModelImportStage, percent: number, message: string) => void
}

export interface ModelImportResult {
  fileName: string
  format: ImportSourceFormat
  unitScale: ImportUnitScale
  needsUnitsPrompt: boolean
  glbBytes: Uint8Array
  glbBase64: string
  /** Final dimensions `[width, height, depth]` in metres after unit scale & orientation. */
  sizeM: Vec3
  /** Unscaled dimensions `[width, height, depth]` in source units (for instant live unit preview). */
  rawSize: Vec3
  triangleCount: number
  meshNames: string[]
  colliders: ImportedColliderBox[]
  warnings: ModelImportWarning[]
  suggestedRole: ImportModelRole
  compressed: boolean
}

export function detectModelFormat(fileName: string): ImportSourceFormat | null {
  const lower = fileName.trim().toLowerCase()
  if (lower.endsWith('.glb')) return 'glb'
  if (lower.endsWith('.gltf')) return 'gltf'
  if (lower.endsWith('.obj')) return 'obj'
  if (lower.endsWith('.stl')) return 'stl'
  return null
}

export function formatNeedsUnitsPrompt(format: ImportSourceFormat): boolean {
  return format === 'stl' || format === 'obj'
}

export function computePreviewSizeM(
  rawSize: Vec3,
  unitScale: ImportUnitScale,
  extraScale = 1,
): Vec3 {
  const factor = UNIT_TO_METRES[unitScale] * (extraScale > 0 ? extraScale : 1)
  return [
    Math.round(rawSize[0] * factor * 1000) / 1000,
    Math.round(rawSize[1] * factor * 1000) / 1000,
    Math.round(rawSize[2] * factor * 1000) / 1000,
  ]
}

export function formatDimensionsMetres(sizeM: Vec3): string {
  const fmt = (v: number) => (v >= 10 ? v.toFixed(1) : v >= 0.1 ? v.toFixed(2) : v.toFixed(3))
  return `${fmt(sizeM[0])} m × ${fmt(sizeM[1])} m × ${fmt(sizeM[2])} m`
}

export function formatTriangleCountWarning(triangleCount: number): string | null {
  if (triangleCount <= MODEL_TRIANGLE_BUDGET_WARNING) return null
  const k = Math.round(triangleCount / 1000)
  return `${k} k triangles — may slow the scene`
}

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}
