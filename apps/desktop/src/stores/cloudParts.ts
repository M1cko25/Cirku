import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Platform } from '@cirku/ui'
import {
  listMyCloudParts,
  removeCloudPart,
  setCloudPartVisibility,
  uploadCustomPart,
  type PartVisibility,
} from '@/services/cloud/cloudPartsService'
import { cloudErrorMessage, getSupabase, getSupabaseEnv } from '@/services/cloud/supabaseService'
import { requestStorageCleanup } from '@/services/cloud/storageCleanupService'
import { useAuthStore } from '@/stores/auth'
import { useCustomPartsStore } from '@/stores/customParts'
import { useToastsStore } from '@/stores/toasts'

/** Custom part visibility and uploads (step 4.9, Accounts and Cloud v1 section D). */
export const useCloudPartsStore = defineStore('cloudParts', () => {
  const auth = useAuthStore()
  const customParts = useCustomPartsStore()

  /** Cloud visibility per local part id; missing = "Only me". */
  const visibility = ref<Record<string, PartVisibility>>({})
  /** Upload progress 0..1 per part id while uploading. */
  const progress = ref<Record<string, number>>({})
  const error = ref<string | null>(null)
  /** Bumped by the avatar menu "My parts (cloud)" so the Parts panel shows My parts. */
  const focusMyPartsSignal = ref(0)

  async function refresh(platform: Platform) {
    const client = getSupabase(platform)
    const userId = auth.user?.id
    if (!client || !userId) {
      visibility.value = {}
      return
    }
    try {
      const rows = await listMyCloudParts(client, userId)
      visibility.value = Object.fromEntries(rows.map((r) => [r.partId, r.visibility]))
    } catch {
      // Leave the last known state; the menu still works.
    }
  }

  function visibilityOf(partId: string): PartVisibility {
    return visibility.value[partId] ?? 'only-me'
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
        void requestStorageCleanup(client, { force: true })
      } else if (current === 'only-me') {
        progress.value = { ...progress.value, [partId]: 0 }
        await uploadCustomPart(client, env, userId, record.pkg, next, (f) => {
          progress.value = { ...progress.value, [partId]: f }
        })
        useToastsStore().show(`Uploaded "${record.pkg.manifest.name}".`, 'success')
      } else {
        await setCloudPartVisibility(client, userId, partId, next)
      }
      visibility.value = { ...visibility.value, [partId]: next }
    } catch (err) {
      error.value = cloudErrorMessage(err)
    } finally {
      const { [partId]: _done, ...rest } = progress.value
      void _done
      progress.value = rest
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
    focusMyParts,
  }
})
