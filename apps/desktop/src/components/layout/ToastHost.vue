<script setup lang="ts">
import { CheckCircle2, Info, TriangleAlert, X } from '@lucide/vue'
import { useToastsStore } from '@/stores/toasts'

const toastsStore = useToastsStore()
</script>

<template>
  <div
    class="pointer-events-none fixed right-4 bottom-9 z-[60] flex w-72 flex-col items-end gap-2"
    aria-live="polite"
  >
    <div
      v-for="toast in toastsStore.toasts"
      :key="toast.id"
      role="status"
      data-testid="toast"
      class="pointer-events-auto flex w-full items-start gap-2 rounded-lg border border-cirku-border bg-cirku-panel px-3 py-2 text-xs text-cirku-text shadow-lg"
    >
      <CheckCircle2
        v-if="toast.tone === 'success'"
        class="mt-px size-3.5 shrink-0 text-status-run"
      />
      <TriangleAlert
        v-else-if="toast.tone === 'error'"
        class="mt-px size-3.5 shrink-0 text-status-error"
      />
      <Info v-else class="mt-px size-3.5 shrink-0 text-status-info" />
      <span class="min-w-0 flex-1 break-words">{{ toast.message }}</span>
      <button
        type="button"
        aria-label="Dismiss"
        class="shrink-0 text-cirku-muted hover:text-cirku-text"
        @click="toastsStore.dismiss(toast.id)"
      >
        <X class="size-3" />
      </button>
    </div>
  </div>
</template>
