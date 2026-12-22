import type { CustomPartBehaviour, CustomPartPackage } from '@cirku/parts/custom'
import type { PartControl } from '@cirku/parts/sdk'
import type { PartSpec } from '@cirku/parts/spec'

export type Vec3 = [number, number, number]

/** One row of the Part Builder pins table. */
export interface BuilderPinRow {
  id: string
  label: string
  type: string
  voltage?: number
  /** Wire attach point in metres (required for "bring a model" parts). */
  position3d?: Vec3
}

/** Everything the Part Builder edits before Save. */
export interface PartBuilderDraft {
  /** Id of the saved custom part being edited, or `null` for a new part. */
  editingId: string | null
  id: string
  name: string
  category: string
  description: string
  datasheet: string
  modelSource: 'spec' | 'glb'
  spec: PartSpec
  /** Normalised user model (centred, floor-seated GLB) when `modelSource === 'glb'`. */
  userGlb: Uint8Array | null
  userGlbName: string | null
  userGlbTriangles: number
  pins: BuilderPinRow[]
  /** Hands-on controls (Custom Controls v1). */
  controls: PartControl[]
  behaviour: CustomPartBehaviour
  properties: Record<string, unknown>
  origin: 'ai' | 'user'
  verified: boolean
  madeBy: string
  behaviourScript: string | null
  createdAt: string
}

/** Where a new Part Builder session starts ("Start from"). */
export type PartBuilderStart =
  | { kind: 'blank' }
  | { kind: 'existing'; partId: string }
  | { kind: 'edit'; partId: string }
  | { kind: 'package'; pkg: CustomPartPackage }
  | { kind: 'specFile'; raw: unknown; fileName: string }

/** A custom part known to this session: saved on this PC or embedded in the open project. */
export interface CustomPartRecord {
  pkg: CustomPartPackage
  /** `local`: in `$APPDATA/custom-parts/`. `project`: only embedded in the open project. */
  source: 'local' | 'project'
  modelUrl?: string
  thumbnailUrl?: string
}
