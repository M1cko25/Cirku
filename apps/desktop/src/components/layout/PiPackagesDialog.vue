<script setup lang="ts">
import { Download } from '@lucide/vue'
import { usePiPackagesStore } from '@/stores/piPackages'

/** Asks once before a Pi script that uses numpy / OpenCV downloads them (9.4). */
const store = usePiPackagesStore()
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.prompt"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cirku-pi-packages-title"
      data-testid="pi-packages-dialog"
    >
      <div
        class="w-full max-w-md rounded-xl border border-cirku-border bg-cirku-panel p-5 shadow-xl"
      >
        <div class="flex items-start gap-3">
          <div
            class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"
          >
            <Download class="size-4.5" />
          </div>
          <div class="min-w-0 flex-1">
            <h2 id="cirku-pi-packages-title" class="text-sm font-semibold text-cirku-text">
              Download Python packages for the Pi
            </h2>
            <p class="mt-1 text-xs leading-relaxed text-cirku-muted">
              Your Raspberry Pi script uses {{ store.prompt.names.join(' and ') }} (about
              {{ store.prompt.approxMb }} MB). They are not part of the app: they download once, the
              first time, from the Pyodide package server (cdn.jsdelivr.net). Download now?
            </p>
          </div>
        </div>
        <div class="mt-4 flex justify-end gap-2">
          <button
            type="button"
            class="h-8 rounded-md border border-cirku-border px-3 text-xs font-medium text-cirku-text hover:bg-cirku-subtle"
            data-testid="pi-packages-later"
            @click="store.answer(false)"
          >
            Not now
          </button>
          <button
            type="button"
            class="h-8 rounded-md bg-brand px-3 text-xs font-medium text-white hover:opacity-90"
            data-testid="pi-packages-download"
            @click="store.answer(true)"
          >
            Download and run
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
