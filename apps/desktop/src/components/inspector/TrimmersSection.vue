<script setup lang="ts">
import { computed } from 'vue'
import type { PartInstance } from '@cirku/project-format'
import {
  formatTrimmerValue,
  trimmerRatio,
  trimmersOf,
  trimmerValueAt,
  type PartTrimmer,
} from '@cirku/parts/sdk'
import { getEffectiveManifestCatalog } from '@/services/partsCatalog'
import { useSimulationStore } from '@/stores/simulation'

/**
 * Onboard potentiometers of a module: the same screws people turn on the 3D model. They work while
 * stopped (saved with the project) and while running (live, kept on Stop).
 */
const props = defineProps<{ part: PartInstance }>()

const simStore = useSimulationStore()

const rows = computed(() =>
  trimmersOf(props.part.partId, getEffectiveManifestCatalog().get(props.part.partId)).map((t) => {
    const value = simStore.getTrimmerValue(props.part, t)
    return {
      t,
      text: formatTrimmerValue(t, value),
      turn: Math.round(trimmerRatio(t, value) * 1000),
    }
  }),
)

/** While stopped each change is an undo step, so it is saved once, when the slider is let go. */
function onTurn(t: PartTrimmer, event: Event, done: boolean) {
  if (!done && !simStore.isLive) return
  const ratio = Number((event.target as HTMLInputElement).value) / 1000
  void simStore.setTrimmer(props.part.id, t.id, trimmerValueAt(t, ratio))
}
</script>

<template>
  <section class="space-y-2" aria-label="Potentiometers">
    <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
      {{ rows.length > 1 ? 'Potentiometers' : 'Potentiometer' }}
    </h3>
    <div v-for="row in rows" :key="row.t.id" class="space-y-1.5">
      <div class="flex items-center justify-between text-xs">
        <span class="text-cirku-muted">{{ row.t.label }}</span>
        <span class="font-mono font-medium text-cirku-text">{{ row.text }}</span>
      </div>
      <input
        type="range"
        min="0"
        max="1000"
        :value="row.turn"
        :aria-label="row.t.label"
        :aria-valuetext="row.text"
        class="h-1.5 w-full cursor-pointer accent-brand"
        @input="onTurn(row.t, $event, false)"
        @change="onTurn(row.t, $event, true)"
      />
    </div>
  </section>
</template>
