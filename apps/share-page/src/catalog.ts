import { getPartModelUrl, getPartThumbnail, partCatalog } from '@cirku/parts'
import type { CatalogLookup } from './viewModel'

/** Built-in parts only: models are bundled from @cirku/parts and served from the same site. */
export const builtInCatalog: CatalogLookup = (partId) => {
  const manifest = partCatalog.get(partId)
  if (!manifest) return undefined
  const datasheet = (manifest as { datasheet?: string | null }).datasheet
  return {
    manifest,
    modelUrl: getPartModelUrl(partId),
    thumbnailUrl: getPartThumbnail(partId),
    datasheet,
  }
}
