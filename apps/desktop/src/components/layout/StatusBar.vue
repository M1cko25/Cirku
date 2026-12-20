<script setup lang="ts">
import { computed } from 'vue'
import { Globe } from '@lucide/vue'
import CirkuLoader from '@/components/brand/CirkuLoader.vue'
import CloudSyncIndicator from '@/components/cloud/CloudSyncIndicator.vue'
import { useCompilerStore } from '@/stores/compiler'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useEditorStore } from '@/stores/editor'
import { useGraphicsStore } from '@/stores/graphics'
import { useProjectStore } from '@/stores/project'
import { useRealNetStore } from '@/stores/realNet'
import { useSimulationStore } from '@/stores/simulation'
import { describeCpuBudget } from '@/services/cpuBudget'
import { isArduinoBoardPartId } from '@/services/compilerService'
import { isPiPartId } from '@/services/piFiles'

const editorStore = useEditorStore()
const projectStore = useProjectStore()
const compilerStore = useCompilerStore()
const simStore = useSimulationStore()
const graphicsStore = useGraphicsStore()
const realNet = useRealNetStore()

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
  if (simStore.isPaused) return 'Sim paused'
  return 'Sim idle'
})

// CPU budget chip (7.3): boards running and whether the simulation keeps up with real time.
const cpuBudget = computed(() =>
  describeCpuBudget({
    boards: projectStore.project.parts.filter(
      (p) => isArduinoBoardPartId(p.partId) || isPiPartId(p.partId),
    ).length,
    speed: simStore.speed,
    realTimeRatio: simStore.realTimeRatio,
    canLowerGraphics: graphicsStore.level !== 'low',
  }),
)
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
      <CirkuLoader v-if="simStore.isCompiling" :size="14" label="Compiling" />
      <span>{{ boardStatusText }}</span>
      <template v-if="compilerStore.toolchainStatus?.ready">
        <span class="text-cirku-border-strong" aria-hidden="true">·</span>
        <span>AVR core ready · offline</span>
      </template>
    </div>

    <div class="flex items-center gap-2.5">
      <template v-if="graphicsStore.noteText">
        <span class="text-cirku-text" data-testid="graphics-auto-note">{{
          graphicsStore.noteText
        }}</span>
        <button
          type="button"
          class="rounded px-1 py-0.5 text-[11px] font-medium text-brand transition-colors hover:bg-cirku-subtle"
          @click="graphicsStore.undoAutoStep()"
        >
          Undo
        </button>
        <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      </template>
      <button
        type="button"
        class="rounded px-1 py-0.5 text-[11px] text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.setDiagnosticsOpen(true)"
      >
        Diagnostics
      </button>
      <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      <template v-if="realNet.chipVisible">
        <button
          type="button"
          data-testid="status-real-network"
          class="inline-flex items-center gap-1 rounded bg-status-warn/20 px-1.5 py-0.5 text-[11px] font-medium text-status-warn transition-colors hover:bg-status-warn/30"
          @click="editorStore.openNetworkPanel()"
        >
          <Globe class="size-3" aria-hidden="true" />
          Real network · {{ realNet.realCallCount }}
        </button>
        <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      </template>
      <Tooltip v-if="simStore.isRunning">
        <TooltipTrigger as-child>
          <span
            data-testid="status-cpu-budget"
            :data-tone="cpuBudget.tone"
            :class="[
              'rounded px-1 py-0.5 font-mono',
              cpuBudget.tone === 'behind' ? 'bg-status-warn/20 text-status-warn' : '',
            ]"
            >{{ cpuBudget.text }}</span
          >
        </TooltipTrigger>
        <TooltipContent v-if="cpuBudget.tips.length > 0" side="top" class="max-w-64">
          <p class="mb-1 font-medium">The simulation is falling behind real time</p>
          <ul class="list-disc pl-4">
            <li v-for="tip in cpuBudget.tips" :key="tip">{{ tip }}</li>
          </ul>
        </TooltipContent>
      </Tooltip>
      <span v-else class="font-mono">{{ simRateText }}</span>
      <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      <Tooltip>
        <TooltipTrigger as-child>
          <button
            type="button"
            data-testid="status-fps"
            class="rounded px-1 py-0.5 font-mono text-[11px] text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
            @click="editorStore.setSettingsOpen(true, 'graphics')"
          >
            {{ editorStore.fps }} fps
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">Graphics: {{ graphicsStore.label }}</TooltipContent>
      </Tooltip>
      <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      <span>{{ projectStore.isDirty ? 'Not saved' : 'Saved locally' }}</span>
      <CloudSyncIndicator />
    </div>
  </footer>
</template>
