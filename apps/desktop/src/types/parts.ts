import type { PartPin } from '@cirku/parts'

export type PartFilterChip = 'all' | 'boards' | 'sensors' | 'output' | 'input' | 'power' | 'other'

export type PartGroupKey = Exclude<PartFilterChip, 'all'>

export interface CatalogPartItem {
  id: string
  /** Full name from part.json. */
  name: string
  /** Concise readable name shown on part cards and tooltips. */
  displayName: string
  category: string
  group: PartGroupKey
  fidelity: string
  thumbnailUrl?: string
  modelUrl?: string
  pinCount: number
  pins: readonly PartPin[]
}

export interface PartGroupSection {
  key: PartGroupKey
  label: string
  parts: CatalogPartItem[]
}
