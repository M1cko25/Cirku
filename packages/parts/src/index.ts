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

/** Every part.json in the library, keyed by part id. */
export const partCatalog: ReadonlyMap<string, PartManifest> = new Map(
  Object.values(manifests).map((m) => [m.id, m]),
)
