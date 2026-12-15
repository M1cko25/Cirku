<script setup lang="ts">
import { computed } from 'vue'
import { useCompilerStore } from '@/stores/compiler'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const editorStore = useEditorStore()
const projectStore = useProjectStore()
const compilerStore = useCompilerStore()
const simStore = useSimulationStore()

const boardStatusText = computed(() => {
  const board = compilerStore.resolvedActiveBoard
  if (!board) {
    if (simStore.isRunning) return 'Simulation running'
    if (simStore.isPaused) return 'Simulation paused'
    return 'Ready'
  }
  if (simStore.isCompiling) return `${board.name} · compiling…`
  if (simStore.isRunning) return `${board.name} · running`
  if (simStore.isPaused) return `${board.name} · paused`
  return `${board.name} · ready`
})

const simRateText = computed(() => {
  if (simStore.isRunning) {
    const ratio = simStore.realTimeRatio > 0 ? simStore.realTimeRatio : simStore.speed
    return `Sim ${ratio.toFixed(2)}× real time`
  }
  if (simStore.isPaused) return 'Sim paused'
  return 'Sim idle'
})
</script>

<template>
  <footer
    class="flex h-6 shrink-0 items-center justify-between border-t border-cirku-border bg-cirku-panel px-3 text-[11px] text-cirku-muted select-none"
  >
    <div class="flex items-center gap-2">
      <span
        :class="[
          'size-1.5 rounded-full',
          simStore.isRunning
            ? 'bg-status-run'
            : simStore.isPaused
              ? 'bg-status-warn'
              : 'bg-cirku-muted/50',
        ]"
        aria-hidden="true"
      />
      <span>{{ boardStatusText }}</span>
      <template v-if="compilerStore.toolchainStatus?.ready">
        <span class="text-cirku-border-strong" aria-hidden="true">·</span>
        <span>AVR core ready · offline</span>
      </template>
    </div>

    <div class="flex items-center gap-2.5">
      <button
        type="button"
        class="rounded px-1 py-0.5 text-[11px] text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.setDiagnosticsOpen(true)"
      >
        Diagnostics
      </button>
      <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      <span class="font-mono">{{ simRateText }}</span>
      <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      <span class="font-mono">{{ editorStore.fps }} fps</span>
      <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      <span>{{ projectStore.isDirty ? 'Not saved' : 'Saved locally' }}</span>
    </div>
  </footer>
</template>
