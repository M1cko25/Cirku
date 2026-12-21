import { loadPartModel, uint8ArrayToBase64 } from '@cirku/scene'
import { signedUrl, type ViewerModel, type ViewerProject } from './viewModel'

export interface LoadResult {
  /** Scene models with their `cirku-asset:` refs replaced by the model data. */
  models: ViewerModel[]
  /** Models that could not be fetched (shown without them, never an error screen). */
  failed: number
}

/** Run `task` over `items`, at most `limit` at a time. */
async function pool<T>(items: readonly T[], limit: number, task: (item: T) => Promise<void>) {
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await task(items[next++]!)
  })
  await Promise.all(workers)
}

/** How many things the loading screen counts: built-in part models plus uploaded scene models. */
export function countLoadSteps(project: ViewerProject): number {
  const urls = new Set(project.parts.map((p) => p.modelUrl).filter(Boolean))
  return urls.size + project.models.filter((m) => m.glbBase64.startsWith('cirku-asset:')).length
}

/**
 * Warm the model cache (built-in parts) and download the owner's uploaded models through the
 * signed links, reporting progress as "n / m". A model that fails to load is skipped: the scene
 * shows a box for it.
 */
export async function loadAssets(
  project: ViewerProject,
  supabaseUrl: string,
  signedPaths: Record<string, string>,
  onProgress: (done: number, total: number) => void,
): Promise<LoadResult> {
  const urls = [...new Set(project.parts.map((p) => p.modelUrl).filter((u): u is string => !!u))]
  const refs = project.models.filter((m) => m.glbBase64.startsWith('cirku-asset:'))
  const total = urls.length + refs.length
  let done = 0
  let failed = 0
  const tick = () => onProgress(++done, total)
  onProgress(0, total)

  const resolved = new Map<string, string>()
  await Promise.all([
    pool(urls, 4, async (url) => {
      try {
        await loadPartModel(url)
      } catch {
        failed++
      }
      tick()
    }),
    pool(refs, 2, async (m) => {
      const path = signedPaths[m.glbBase64]
      try {
        if (!path) throw new Error('no signed link')
        const res = await fetch(signedUrl(supabaseUrl, path), { credentials: 'omit' })
        if (!res.ok) throw new Error(String(res.status))
        resolved.set(m.id, uint8ArrayToBase64(new Uint8Array(await res.arrayBuffer())))
      } catch {
        failed++
      }
      tick()
    }),
  ])

  const models = project.models
    .map((m) =>
      m.glbBase64.startsWith('cirku-asset:') ? { ...m, glbBase64: resolved.get(m.id) ?? '' } : m,
    )
    .filter((m) => m.glbBase64 !== '')
  return { models, failed }
}
