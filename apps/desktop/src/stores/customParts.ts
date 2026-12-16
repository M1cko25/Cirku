import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { makeCustomPartId, type CustomPartPackage } from '@cirku/parts/custom'
import type { ProjectDocument } from '@cirku/project-format'
import type { Platform } from '@cirku/ui'
import { setCustomBoardAliases } from '@/services/compilerService'
import {
  bytesToObjectUrl,
  customRecordToCatalogItem,
  deleteLocalCustomPart,
  embedUsedCustomParts,
  exportCustomPartFile,
  extractEmbeddedCustomParts,
  loadLocalCustomParts,
  revokeObjectUrl,
  saveLocalCustomPart,
} from '@/services/customPartsService'
import { randomSuffix } from '@/services/partBuilderService'
import { setCustomCatalog } from '@/services/partsCatalog'
import type { CustomPartRecord } from '@/types/customParts'

/**
 * Custom parts known to this session (step 3.9): saved on this PC in `$APPDATA/custom-parts/` or
 * embedded in the open project. Feeds the parts catalog, the compiler (boards "based on" a library
 * board) and the simulation behaviour registry.
 */
export const useCustomPartsStore = defineStore('customParts', () => {
  const records = shallowRef<ReadonlyMap<string, CustomPartRecord>>(new Map())
  const loaded = shallowRef(false)
  const loadErrors = shallowRef<string[]>([])
  const lastError = shallowRef<string | null>(null)

  const packages = computed(() => [...records.value.values()].map((r) => r.pkg))
  const packageMap = computed(
    () => new Map([...records.value.values()].map((r) => [r.pkg.manifest.id, r.pkg])),
  )

  function publish(next: Map<string, CustomPartRecord>) {
    records.value = next
    const list = [...next.values()]
    setCustomCatalog(
      list.map(customRecordToCatalogItem),
      list.map((r) => r.pkg.manifest),
    )
    const aliases = new Map<string, string>()
    for (const r of list) {
      if (r.pkg.meta.behaviour.kind === 'based_on') {
        aliases.set(r.pkg.manifest.id, r.pkg.meta.behaviour.partId)
      }
    }
    setCustomBoardAliases(aliases)
  }

  function makeRecord(
    pkg: CustomPartPackage,
    source: CustomPartRecord['source'],
  ): CustomPartRecord {
    return {
      pkg,
      source,
      modelUrl: bytesToObjectUrl(pkg.modelGlb, 'model/gltf-binary'),
      thumbnailUrl: bytesToObjectUrl(pkg.thumbnailPng, 'image/png'),
    }
  }

  function upsert(pkg: CustomPartPackage, source: CustomPartRecord['source']) {
    const next = new Map(records.value)
    const old = next.get(pkg.manifest.id)
    if (old) {
      revokeObjectUrl(old.modelUrl)
      revokeObjectUrl(old.thumbnailUrl)
    }
    next.set(pkg.manifest.id, makeRecord(pkg, source))
    publish(next)
  }

  async function loadLocal(platform: Platform): Promise<void> {
    const result = await loadLocalCustomParts(platform)
    loadErrors.value = result.errors
    const next = new Map(records.value)
    for (const pkg of result.packages) {
      const old = next.get(pkg.manifest.id)
      if (old) {
        revokeObjectUrl(old.modelUrl)
        revokeObjectUrl(old.thumbnailUrl)
      }
      next.set(pkg.manifest.id, makeRecord(pkg, 'local'))
    }
    publish(next)
    loaded.value = true
  }

  async function save(platform: Platform, pkg: CustomPartPackage): Promise<boolean> {
    lastError.value = null
    try {
      await saveLocalCustomPart(platform, pkg)
      upsert(pkg, 'local')
      return true
    } catch (err) {
      lastError.value = `Could not save the part: ${String(err)}`
      return false
    }
  }

  async function remove(platform: Platform, partId: string): Promise<boolean> {
    lastError.value = null
    const rec = records.value.get(partId)
    if (!rec) return false
    try {
      if (rec.source === 'local') await deleteLocalCustomPart(platform, partId)
      const next = new Map(records.value)
      next.delete(partId)
      revokeObjectUrl(rec.modelUrl)
      revokeObjectUrl(rec.thumbnailUrl)
      publish(next)
      return true
    } catch (err) {
      lastError.value = `Could not delete the part: ${String(err)}`
      return false
    }
  }

  async function duplicate(platform: Platform, partId: string): Promise<string | null> {
    const rec = records.value.get(partId)
    if (!rec) return null
    const name = `${rec.pkg.manifest.name} (copy)`.slice(0, 100)
    const now = new Date().toISOString()
    const copy: CustomPartPackage = {
      ...rec.pkg,
      manifest: { ...rec.pkg.manifest, id: makeCustomPartId(name, randomSuffix()), name },
      meta: { ...rec.pkg.meta, createdAt: now, updatedAt: now },
    }
    return (await save(platform, copy)) ? copy.manifest.id : null
  }

  async function exportPart(platform: Platform, partId: string): Promise<string | null> {
    lastError.value = null
    const rec = records.value.get(partId)
    if (!rec) return null
    try {
      return await exportCustomPartFile(platform, rec.pkg)
    } catch (err) {
      lastError.value = `Could not export the part: ${String(err)}`
      return null
    }
  }

  /** Make parts embedded in an opened project available (local copies win). */
  function registerEmbedded(project: ProjectDocument) {
    const embedded = extractEmbeddedCustomParts(project)
    if (embedded.length === 0) return
    const next = new Map(records.value)
    for (const pkg of embedded) {
      if (next.has(pkg.manifest.id)) continue
      next.set(pkg.manifest.id, makeRecord(pkg, 'project'))
    }
    publish(next)
  }

  /** The project as it should be written to disk, with used custom parts embedded. */
  function withEmbeddedParts(project: ProjectDocument): ProjectDocument {
    return embedUsedCustomParts(project, packageMap.value)
  }

  return {
    records,
    packages,
    packageMap,
    loaded,
    loadErrors,
    lastError,
    get: (partId: string) => records.value.get(partId),
    loadLocal,
    save,
    remove,
    duplicate,
    exportPart,
    registerEmbedded,
    withEmbeddedParts,
  }
})
