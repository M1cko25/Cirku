import type { PartManifest } from './types'

export {
  isValidPartPin,
  resolveBreadboardHoleNet,
  type BreadboardConnectivity,
  type BreadboardRailConnectivity,
  type InternalGroupsConnectivity,
  type PartConnectivity,
  type PartManifest,
  type PartPin,
} from './types'

const manifests = import.meta.glob<PartManifest>('./*/*/part.json', {
  eager: true,
  import: 'default',
})

const thumbnails = import.meta.glob<string>('./*/*/thumbnail.png', {
  eager: true,
  import: 'default',
})

const models = import.meta.glob<string>('./*/*/model.glb', {
  eager: true,
  query: '?url',
  import: 'default',
})

const catalogEntries: [string, PartManifest][] = []
const thumbnailEntries: [string, string][] = []
const modelEntries: [string, string][] = []

for (const [manifestPath, manifest] of Object.entries(manifests)) {
  catalogEntries.push([manifest.id, manifest])
  const thumbPath = manifestPath.replace(/part\.json$/, 'thumbnail.png')
  const thumbUrl = thumbnails[thumbPath]
  if (thumbUrl) {
    thumbnailEntries.push([manifest.id, thumbUrl])
  }
  const modelPath = manifestPath.replace(/part\.json$/, 'model.glb')
  const modelUrl = models[modelPath]
  if (modelUrl) {
    modelEntries.push([manifest.id, modelUrl])
  }
}

/** Every part.json in the library, keyed by part id. */
export const partCatalog: ReadonlyMap<string, PartManifest> = new Map(catalogEntries)

/** Resolved thumbnail asset URLs for every part in the library, keyed by part id. */
export const partThumbnails: ReadonlyMap<string, string> = new Map(thumbnailEntries)

/** Resolved GLB model asset URLs for every part in the library, keyed by part id. */
export const partModels: ReadonlyMap<string, string> = new Map(modelEntries)

export function getPartThumbnail(partId: string): string | undefined {
  return partThumbnails.get(partId)
}

export function getPartModelUrl(partId: string): string | undefined {
  return partModels.get(partId)
}

export {
  getLedColorSwatch,
  getPropertyMeta,
  humanizePropertyKey,
  LED_COLOR_SWATCHES,
  PROPERTY_META,
  READ_ONLY_PROPERTY_KEYS,
  type BooleanPropertyMeta,
  type ChoiceOption,
  type ChoicePropertyMeta,
  type ColorPropertyMeta,
  type LedColorName,
  type LedColorSwatch,
  type NumberPropertyMeta,
  type PropertyKind,
  type PropertyMeta,
  type ReadOnlyPropertyMeta,
} from './propertyMeta'
