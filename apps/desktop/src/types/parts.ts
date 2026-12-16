import type { PartPin } from '@cirku/parts'

export type PartFilterChip =
  'all' | 'boards' | 'sensors' | 'output' | 'input' | 'power' | 'other' | 'mine'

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
  properties: Readonly<Record<string, unknown>>
  /** Set for custom parts (step 3.9). */
  custom?: {
    /** "AI-made, unverified" / "Custom", or null once checked. */
    badge: string | null
    source: 'local' | 'project'
  }
}

export interface PartGroupSection {
  key: PartGroupKey
  label: string
  parts: CatalogPartItem[]
}
