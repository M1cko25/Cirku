export type PartFilterChip =
  | 'all'
  | 'boards'
  | 'sensors'
  | 'output'
  | 'input'
  | 'power'
  | 'other'

export type PartGroupKey = Exclude<PartFilterChip, 'all'>

export interface CatalogPartItem {
  id: string
  name: string
  category: string
  group: PartGroupKey
  fidelity: string
  thumbnailUrl?: string
  pinCount: number
}

export interface PartGroupSection {
  key: PartGroupKey
  label: string
  parts: CatalogPartItem[]
}
