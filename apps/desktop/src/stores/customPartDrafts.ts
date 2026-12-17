import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import type { CustomPartDraftData } from '@cirku/project-api'

/**
 * Part drafts an AI made this session (step 6.8): created by `create_custom_part`, shown on the
 * assistant's change card, and kept until saved or the app closes. Nothing here is on disk.
 */
export const useCustomPartDraftsStore = defineStore('customPartDrafts', () => {
  const drafts = shallowRef<ReadonlyMap<string, CustomPartDraftData>>(new Map())

  function get(partId: string): CustomPartDraftData | null {
    return drafts.value.get(partId) ?? null
  }

  function put(draft: CustomPartDraftData) {
    const next = new Map(drafts.value)
    next.set(draft.partId, draft)
    drafts.value = next
  }

  function remove(partId: string) {
    const next = new Map(drafts.value)
    next.delete(partId)
    drafts.value = next
  }

  return { drafts, get, put, remove }
})
