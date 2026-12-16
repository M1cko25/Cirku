import { shallowRef } from 'vue'
import { getPartModelUrl, getPartThumbnail, partCatalog, type PartManifest } from '@cirku/parts'
import type { CatalogPartItem, PartFilterChip, PartGroupKey, PartGroupSection } from '@/types/parts'

/** Concise card display names for parts whose manifest name would truncate unreadably. */
const CARD_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  pi4b: 'Raspberry Pi 4 B compatible',
  pi5: 'Raspberry Pi 5 compatible',
}

export function resolvePartDisplayName(manifest: Pick<PartManifest, 'id' | 'name'>): string {
  return CARD_DISPLAY_NAMES[manifest.id] ?? manifest.name
}

export const PART_FILTER_CHIPS: readonly { key: PartFilterChip; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'boards', label: 'Boards' },
  { key: 'sensors', label: 'Sensors' },
  { key: 'output', label: 'Output' },
  { key: 'input', label: 'Input' },
  { key: 'power', label: 'Power' },
  { key: 'other', label: 'Other' },
  { key: 'mine', label: 'My parts' },
]

const GROUP_ORDER: readonly PartGroupKey[] = [
  'boards',
  'sensors',
  'output',
  'input',
  'power',
  'other',
]

const GROUP_LABELS: Record<PartGroupKey, string> = {
  boards: 'Boards',
  sensors: 'Sensors',
  output: 'Output',
  input: 'Input',
  power: 'Power',
  other: 'Other',
  mine: 'My parts',
}

/** Map raw `part.json` categories into the six Editor Shell v1 filter chips. */
export function resolvePartGroup(manifest: Pick<PartManifest, 'id' | 'category'>): PartGroupKey {
  switch (manifest.category) {
    case 'boards':
      return 'boards'
    case 'sensors':
      return 'sensors'
    case 'actuators':
    case 'displays':
    case 'lights':
      return 'output'
    case 'input':
      return 'input'
    case 'power':
      return 'power'
    case 'basic':
      if (manifest.id.startsWith('led_') || manifest.id.startsWith('rgb_led_')) {
        return 'output'
      }
      return 'other'
    default:
      return 'other'
  }
}

const catalogItems: CatalogPartItem[] = Array.from(partCatalog.values())
  .map((manifest) => ({
    id: manifest.id,
    name: manifest.name,
    displayName: resolvePartDisplayName(manifest),
    category: manifest.category,
    group: resolvePartGroup(manifest),
    fidelity: manifest.fidelity,
    thumbnailUrl: getPartThumbnail(manifest.id),
    modelUrl: getPartModelUrl(manifest.id),
    pinCount: manifest.pins.length,
    pins: manifest.pins,
    properties: manifest.properties ?? {},
  }))
  .sort((a, b) => a.displayName.localeCompare(b.displayName))

const catalogById = new Map<string, CatalogPartItem>(catalogItems.map((item) => [item.id, item]))

/**
 * Custom parts (step 3.9) merged into the catalog. Reactive so placed custom parts refresh when a
 * part is edited in the builder; set by the customParts store only.
 */
const customItems = shallowRef<readonly CatalogPartItem[]>([])
const customById = shallowRef<ReadonlyMap<string, CatalogPartItem>>(new Map())
const customManifests = shallowRef<ReadonlyMap<string, PartManifest>>(new Map())
let effectiveCatalogCache: {
  key: ReadonlyMap<string, PartManifest>
  value: ReadonlyMap<string, PartManifest>
} | null = null

export function setCustomCatalog(
  items: readonly CatalogPartItem[],
  manifests: readonly PartManifest[],
) {
  customItems.value = [...items].sort((a, b) => a.displayName.localeCompare(b.displayName))
  customById.value = new Map(items.map((item) => [item.id, item]))
  customManifests.value = new Map(manifests.map((m) => [m.id, m]))
}

export function listCatalogParts(): readonly CatalogPartItem[] {
  if (customItems.value.length === 0) return catalogItems
  return [...catalogItems, ...customItems.value]
}

export function listLibraryParts(): readonly CatalogPartItem[] {
  return catalogItems
}

export function getCatalogPart(partId: string): CatalogPartItem | undefined {
  return catalogById.get(partId) ?? customById.value.get(partId)
}

/** Library `part.json` manifests plus custom part manifests (for the net solver and wiring checks). */
export function getEffectiveManifestCatalog(): ReadonlyMap<string, PartManifest> {
  const custom = customManifests.value
  if (custom.size === 0) return partCatalog
  if (effectiveCatalogCache?.key === custom) return effectiveCatalogCache.value
  const merged = new Map<string, PartManifest>(partCatalog)
  for (const [id, manifest] of custom) merged.set(id, manifest)
  effectiveCatalogCache = { key: custom, value: merged }
  return merged
}

export function filterAndGroupParts(
  parts: readonly CatalogPartItem[],
  chip: PartFilterChip,
  query: string,
): PartGroupSection[] {
  const normalizedQuery = query.trim().toLowerCase()
  const filtered = parts.filter((part) => {
    if (chip === 'mine' && !part.custom) return false
    if (chip !== 'all' && chip !== 'mine' && part.group !== chip) return false
    if (!normalizedQuery) return true
    return (
      part.name.toLowerCase().includes(normalizedQuery) ||
      part.displayName.toLowerCase().includes(normalizedQuery) ||
      part.id.toLowerCase().includes(normalizedQuery) ||
      part.category.toLowerCase().includes(normalizedQuery)
    )
  })

  if (chip === 'mine') {
    return filtered.length > 0 ? [{ key: 'mine', label: GROUP_LABELS.mine, parts: filtered }] : []
  }

  const buckets = new Map<PartGroupKey, CatalogPartItem[]>()
  for (const part of filtered) {
    const existing = buckets.get(part.group)
    if (existing) existing.push(part)
    else buckets.set(part.group, [part])
  }

  const sections: PartGroupSection[] = []
  for (const key of GROUP_ORDER) {
    const groupParts = buckets.get(key)
    if (groupParts && groupParts.length > 0) {
      sections.push({
        key,
        label: GROUP_LABELS[key],
        parts: groupParts,
      })
    }
  }
  return sections
}
