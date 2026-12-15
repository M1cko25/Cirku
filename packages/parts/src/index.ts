export interface PartPin {
  id: string
  label: string
  type: string
  voltage?: number
}

export interface PartManifest {
  id: string
  name: string
  category: string
  fidelity: string
  properties?: Record<string, unknown>
  pins: PartPin[]
}

const manifests = import.meta.glob<PartManifest>('./*/*/part.json', {
  eager: true,
  import: 'default',
})

const thumbnails = import.meta.glob<string>('./*/*/thumbnail.png', {
  eager: true,
  import: 'default',
})

const catalogEntries: [string, PartManifest][] = []
const thumbnailEntries: [string, string][] = []

for (const [manifestPath, manifest] of Object.entries(manifests)) {
  catalogEntries.push([manifest.id, manifest])
  const thumbPath = manifestPath.replace(/part\.json$/, 'thumbnail.png')
  const thumbUrl = thumbnails[thumbPath]
  if (thumbUrl) {
    thumbnailEntries.push([manifest.id, thumbUrl])
  }
}

/** Every part.json in the library, keyed by part id. */
export const partCatalog: ReadonlyMap<string, PartManifest> = new Map(catalogEntries)

/** Resolved thumbnail asset URLs for every part in the library, keyed by part id. */
export const partThumbnails: ReadonlyMap<string, string> = new Map(thumbnailEntries)

export function getPartThumbnail(partId: string): string | undefined {
  return partThumbnails.get(partId)
}
