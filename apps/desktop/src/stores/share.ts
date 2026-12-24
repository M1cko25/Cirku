import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Platform } from '@cirku/ui'
import { asLocalCopy } from '@/services/cloud/cloudProjectsService'
import {
  createShareLink,
  fetchSharedProject,
  getProjectShareLink,
  setShareLinkEnabled,
  shareUrl,
} from '@/services/cloud/shareService'
import { cloudErrorMessage, getSupabase, getSupabaseEnv } from '@/services/cloud/supabaseService'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useProjectFilesStore } from '@/stores/projectFiles'
import { useProjectStore } from '@/stores/project'
import { useToastsStore } from '@/stores/toasts'

/** Share dialog, opening shared links read-only and Remix (step 4.5, Accounts and Cloud v1 C). */
export const useShareStore = defineStore('share', () => {
  const auth = useAuthStore()
  const cloud = useCloudSyncStore()
  const files = useProjectFilesStore()
  const project = useProjectStore()

  const dialogOpen = ref(false)
  const preparing = ref(false)
  const step = ref<string | null>(null)
  const slug = ref<string | null>(null)
  const enabled = ref(false)
  const error = ref<string | null>(null)
  /** The sync conflict question was closed without an answer. */
  const needsVersionChoice = ref(false)
  const copied = ref(false)
  const opening = ref(false)

  function reset() {
    slug.value = null
    enabled.value = false
    error.value = null
    needsVersionChoice.value = false
    copied.value = false
    step.value = null
  }

  /** Top bar Share. Signed out, it opens the sign-in dialog first. */
  function openShareDialog(platform: Platform) {
    if (files.readOnlyShare) return
    if (!auth.isSignedIn) {
      auth.openSignIn(() => openShareDialog(platform))
      return
    }
    reset()
    dialogOpen.value = true
    void prepare(platform)
  }

  /** After the sync conflict question was closed without an answer: sync again, which asks again. */
  function retryAfterConflict(platform: Platform) {
    reset()
    void prepare(platform)
  }

  /** The project must be synced; if it is not, sync it first, then make (or reuse) the link. */
  async function prepare(platform: Platform) {
    const client = getSupabase(platform)
    if (!client) return
    preparing.value = true
    cloud.conflictUnanswered = false
    try {
      // Sharing implies keeping the project in the cloud.
      await cloud.updateEntry(platform, project.project.id, { keepInCloud: true })
      if (project.isDirty || !files.currentFilePath) {
        step.value = 'Saving…'
        const saved = await files.saveProject(platform)
        if (!saved) {
          error.value = 'Save the project first to share it.'
          return
        }
      }
      await cloud.whenIdle()
      let entry = await cloud.entryFor(platform, project.project.id)
      const synced = entry.projectId && cloud.syncState === 'synced'
      // Do not ask the conflict question again right after it was closed.
      if (!synced && !cloud.conflictUnanswered) {
        step.value = 'Syncing…'
        await cloud.syncNow(platform)
        entry = await cloud.entryFor(platform, project.project.id)
      }
      if (!entry.projectId || cloud.syncState !== 'synced') {
        needsVersionChoice.value = cloud.conflictUnanswered
        error.value =
          cloud.syncError ?? 'The project could not be synced, so it cannot be shared yet.'
        return
      }
      step.value = 'Making the link…'
      const existing = await getProjectShareLink(client, entry.projectId)
      const link = existing?.enabled ? existing : await createShareLink(client, entry.projectId)
      slug.value = link.slug
      enabled.value = link.enabled
    } catch (err) {
      error.value = cloudErrorMessage(err)
    } finally {
      preparing.value = false
      step.value = null
    }
  }

  async function setEnabled(platform: Platform, value: boolean) {
    const client = getSupabase(platform)
    if (!client || !slug.value) return
    error.value = null
    try {
      if (value) {
        const entry = await cloud.entryFor(platform, project.project.id)
        if (!entry.projectId) return
        const link = await createShareLink(client, entry.projectId)
        slug.value = link.slug
        enabled.value = link.enabled
      } else {
        await setShareLinkEnabled(client, slug.value, false)
        enabled.value = false
      }
    } catch (err) {
      error.value = cloudErrorMessage(err)
    }
  }

  async function copyLink() {
    if (!slug.value) return
    try {
      await navigator.clipboard.writeText(shareUrl(slug.value))
      copied.value = true
      setTimeout(() => (copied.value = false), 2000)
    } catch {
      error.value = 'Could not copy. Select the link and copy it.'
    }
  }

  /** cirku://open/<slug>: open read-only with a "Shared by … · read-only" bar. */
  async function openSharedLink(platform: Platform, linkSlug: string) {
    const client = getSupabase(platform)
    const env = getSupabaseEnv()
    if (!client || !env) {
      useToastsStore().show(
        'Shared projects need the Cirku cloud, which is not set up in this build.',
        'error',
      )
      return
    }
    opening.value = true
    try {
      const shared = await fetchSharedProject(client, env.url, linkSlug)
      await files.openReadOnlyShare(platform, shared.document, {
        slug: shared.slug,
        title: shared.title,
        ownerName: shared.ownerName,
      })
      cloud.syncState = 'none'
    } catch (err) {
      useToastsStore().show(cloudErrorMessage(err), 'error', 8000)
    } finally {
      opening.value = false
    }
  }

  /** Remix: saves a local copy you can edit (a new project; it remembers where it came from). */
  async function remix(platform: Platform) {
    const info = files.readOnlyShare
    if (!info) return
    const copy = asLocalCopy(project.project, `${info.title} (remix)`)
    if (!(await files.openUnsavedDocument(platform, copy))) return
    if (auth.isSignedIn) await cloud.rememberRemix(platform, copy.id, info.slug)
    const saved = await files.saveProjectAs(platform)
    if (saved)
      useToastsStore().show(`Remixed "${info.title}". This copy is yours to edit.`, 'success')
  }

  return {
    dialogOpen,
    preparing,
    step,
    slug,
    enabled,
    error,
    needsVersionChoice,
    copied,
    opening,
    openShareDialog,
    retryAfterConflict,
    setEnabled,
    copyLink,
    openSharedLink,
    remix,
  }
})
