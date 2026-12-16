import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface Toast {
  id: number
  message: string
  tone: 'info' | 'success' | 'error'
}

/** Small transient messages in the bottom-right corner ("Signed in as ..."). */
export const useToastsStore = defineStore('toasts', () => {
  const toasts = ref<Toast[]>([])
  let nextId = 1

  function dismiss(id: number) {
    toasts.value = toasts.value.filter((t) => t.id !== id)
  }

  function show(message: string, tone: Toast['tone'] = 'info', durationMs = 4000) {
    const id = nextId++
    toasts.value = [...toasts.value.slice(-3), { id, message, tone }]
    if (durationMs > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => dismiss(id), durationMs)
    }
    return id
  }

  return { toasts, show, dismiss }
})
