import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import type { Platform } from '@cirku/ui'
import type { CustomPartPackage } from '@cirku/parts/custom'
import {
  listMyCloudParts,
  packagePartForUpload,
  packageVersion,
  partChangedSinceUpload,
  removeCloudPart,
  setCloudPartVisibility,
  uploadCustomPart,
  type CloudPartRow,
  type PartVisibility,
} from '@/services/cloud/cloudPartsService'
import { cloudErrorMessage, getSupabase, getSupabaseEnv } from '@/services/cloud/supabaseService'
import { requestStorageCleanup } from '@/services/cloud/storageCleanupService'
import { useAuthStore } from '@/stores/auth'
import { useCustomPartsStore } from '@/stores/customParts'
import { useToastsStore } from '@/stores/toasts'

type UploadedVersion = Pick<CloudPartRow, 'version' | 'contentSha256'>

/** Content hash per package object; packages are immutable, so the hash never goes stale. */
const hashCache = new WeakMap<CustomPartPackage, Promise<string>>()
function localHash(pkg: CustomPartPackage): Promise<string> {
  let hash = hashCache.get(pkg)
  if (!hash) {
    hash = packagePartForUpload(pkg).then((r) => r.contentSha256)
    hashCache.set(pkg, hash)
  }
  return hash
}

/**
 * Custom part visibility and uploads (step 4.9, Accounts and Cloud v1 section D), and "Changed"
 * / "Upload new version" for parts edited after their upload (ADR-040).
 */
export const useCloudPartsStore = defineStore('cloudParts', () => {
  const auth = useAuthStore()
  const customParts = useCustomPartsStore()

  /** Cloud visibility per local part id; missing = "Only me". */
  const visibility = ref<Record<string, PartVisibility>>({})
  /** Upload progress 0..1 per part id while uploading. */
  const progress = ref<Record<string, number>>({})
  const error = ref<string | null>(null)
  /** What is in the cloud per part id (signed-in user's own parts). */
  const uploaded = ref<Record<string, UploadedVersion>>({})
  /** Part ids whose local package differs from the uploaded one. */
  const changed = ref<Record<string, boolean>>({})
  /** Bumped by the avatar menu "My parts (cloud)" so the Parts panel shows My parts. */
  const focusMyPartsSignal = ref(0)

  async function refresh(platform: Platform) {
    const client = getSupabase(platform)
    const userId = auth.user?.id
    if (!client || !userId) {
      visibility.value = {}
      uploaded.value = {}
      return
    }
    try {
      const rows = await listMyCloudParts(client, userId)
      visibility.value = Object.fromEntries(rows.map((r) => [r.partId, r.visibility]))
      uploaded.value = Object.fromEntries(
        rows.map((r) => [r.partId, { version: r.version, contentSha256: r.contentSha256 }]),
      )
    } catch {
      // Leave the last known state; the menu still works.
    }
  }

  function visibilityOf(partId: string): PartVisibility {
    return visibility.value[partId] ?? 'only-me'
  }

  let compareRun = 0
  /** Recomputes `changed` from the local packages and what was uploaded. */
  async function compare() {
    const run = ++compareRun
    const next: Record<string, boolean> = {}
    for (const [partId, version] of Object.entries(uploaded.value)) {
      const pkg = customParts.get(partId)?.pkg
      if (!pkg) continue
      const contentSha256 = await localHash(pkg)
      next[partId] = partChangedSinceUpload(version, {
        contentSha256,
        version: packageVersion(pkg),
      })
    }
    if (run === compareRun) changed.value = next
  }
  // Best effort: without a hash the badge just does not show.
  watch([uploaded, () => customParts.packageMap], () => void compare().catch(() => {}), {
    immediate: true,
  })

  function isChanged(partId: string): boolean {
    return visibilityOf(partId) !== 'only-me' && changed.value[partId] === true
  }

  async function upload(
    platform: Platform,
    partId: string,
    target: Exclude<PartVisibility, 'only-me'>,
  ): Promise<string | null> {
    const client = getSupabase(platform)
    const env = getSupabaseEnv()
    const userId = auth.user?.id
    const record = customParts.get(partId)
    if (!client || !env || !userId || !record) return null
    progress.value = { ...progress.value, [partId]: 0 }
    const result = await uploadCustomPart(client, env, userId, record.pkg, target, (f) => {
      progress.value = { ...progress.value, [partId]: f }
    })
    uploaded.value = { ...uploaded.value, [partId]: result }
    return record.pkg.manifest.name
  }

  function clearProgress(partId: string) {
    const { [partId]: _done, ...rest } = progress.value
    void _done
    progress.value = rest
  }

  /** "Upload new version": the edited package replaces the cloud copy; same visibility. */
  async function uploadNewVersion(platform: Platform, partId: string) {
    error.value = null
    const current = visibilityOf(partId)
    if (current === 'only-me') return
    if (!auth.isSignedIn) {
      auth.openSignIn(() => void uploadNewVersion(platform, partId))
      return
    }
    try {
      const name = await upload(platform, partId, current)
      if (!name) return
      useToastsStore().show(`Uploaded the new version of "${name}".`, 'success')
      // The previous file is queued for removal; remove it now rather than within 10 minutes.
      const client = getSupabase(platform)
      if (client) void requestStorageCleanup(client, { force: true })
    } catch (err) {
      error.value = cloudErrorMessage(err)
    } finally {
      clearProgress(partId)
    }
  }

  async function setVisibility(platform: Platform, partId: string, next: PartVisibility) {
    error.value = null
    if (!auth.isSignedIn) {
      auth.openSignIn(() => void setVisibility(platform, partId, next))
      return
    }
    const client = getSupabase(platform)
    const env = getSupabaseEnv()
    const userId = auth.user?.id
    const record = customParts.get(partId)
    if (!client || !env || !userId || !record) return
    const current = visibilityOf(partId)
    if (current === next) return
    try {
      if (next === 'only-me') {
        await removeCloudPart(client, userId, partId)
        const { [partId]: _removed, ...rest } = uploaded.value
        void _removed
        uploaded.value = rest
        void requestStorageCleanup(client, { force: true })
      } else if (current === 'only-me') {
        await upload(platform, partId, next)
        useToastsStore().show(`Uploaded "${record.pkg.manifest.name}".`, 'success')
      } else {
        await setCloudPartVisibility(client, userId, partId, next)
      }
      visibility.value = { ...visibility.value, [partId]: next }
    } catch (err) {
      error.value = cloudErrorMessage(err)
    } finally {
      clearProgress(partId)
    }
  }

  function focusMyParts() {
    focusMyPartsSignal.value++
  }

  return {
    visibility,
    progress,
    error,
    focusMyPartsSignal,
    refresh,
    visibilityOf,
    setVisibility,
    uploaded,
    changed,
    isChanged,
    uploadNewVersion,
    focusMyParts,
  }
})
