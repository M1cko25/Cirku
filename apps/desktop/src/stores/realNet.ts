import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { RealNetAnswer, RealNetPermissionRequest } from '@/services/realNet/realNetHost'
import { setRealNetPrompt } from '@/services/realNet/realNetSession'
import { countRealRows } from '@/services/realNet/settings'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

/** A board waiting for an answer to the first-time prompt (8.6). */
export interface PendingRealNetRequest {
  readonly req: RealNetPermissionRequest
  readonly resolve: (answer: RealNetAnswer) => void
}

/**
 * UI state of the real-internet bridge: the first-time prompt queue, the "came from someone else"
 * banner and the status chip count. Settings themselves live in the project (`realNetwork`).
 */
export const useRealNetStore = defineStore('realNet', () => {
  const pending = shallowRef<PendingRealNetRequest[]>([])
  const foreignBanner = ref(false)

  const chipVisible = computed(
    () => useSimulationStore().isRunning && useProjectStore().project.realNetwork?.enabled === true,
  )
  const realCallCount = computed(() => countRealRows(useNetworkStore().packets))

  /** Registers the dialog's queue with the session. Returns the unregister function. */
  function install(): () => void {
    setRealNetPrompt(
      (req) =>
        new Promise<RealNetAnswer>((resolve) => {
          pending.value = [...pending.value, { req, resolve }]
        }),
    )
    return () => {
      setRealNetPrompt(null)
      answer('block')
    }
  }

  /** One answer for every host waiting in the dialog. */
  function answer(answer: RealNetAnswer) {
    const waiting = pending.value
    pending.value = []
    for (const p of waiting) p.resolve(answer)
  }

  return { pending, foreignBanner, chipVisible, realCallCount, install, answer }
})
