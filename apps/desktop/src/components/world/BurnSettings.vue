<script setup lang="ts">
import type { Burn, BurnMaterial } from '@cirku/project-format'
import { Switch } from '@/components/ui/switch'

/** "Can burn", material and burn time, for a box and for an imported model (Fire and Smoke v1, I). */
const props = defineProps<{ canBurn: boolean; burn: Burn; disabled?: boolean }>()
const emit = defineEmits<{ canBurn: [value: boolean]; burn: [value: Burn] }>()

const MATERIALS: readonly { value: BurnMaterial; label: string }[] = [
  { value: 'paper', label: 'Paper' },
  { value: 'wood', label: 'Wood' },
  { value: 'fabric', label: 'Fabric' },
]
const MIN_S = 5
const MAX_S = 3600

function commitSeconds(input: HTMLInputElement) {
  const value = Number(input.value)
  if (input.value.trim() === '' || !Number.isFinite(value)) {
    input.value = String(props.burn.burnSec)
    return
  }
  const burnSec = Math.min(MAX_S, Math.max(MIN_S, Math.round(value)))
  input.value = String(burnSec)
  emit('burn', { ...props.burn, burnSec })
}
</script>

<template>
  <div class="space-y-2.5">
    <div class="flex items-center justify-between gap-2">
      <span class="text-[11px] text-cirku-muted">Can burn</span>
      <Switch
        :model-value="canBurn"
        :disabled="disabled"
        aria-label="Can burn"
        @update:model-value="emit('canBurn', Boolean($event))"
      />
    </div>
    <template v-if="canBurn">
      <div class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
        <span>Material</span>
        <div class="grid w-40 grid-cols-3 gap-1">
          <button
            v-for="opt in MATERIALS"
            :key="opt.value"
            type="button"
            :disabled="disabled"
            :aria-pressed="burn.material === opt.value"
            :class="[
              'rounded-md border px-1.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
              burn.material === opt.value
                ? 'border-brand bg-brand-subtle text-brand'
                : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
            ]"
            @click="emit('burn', { ...burn, material: opt.value })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <label class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
        <span>Burns for</span>
        <span class="flex items-center gap-1">
          <input
            type="number"
            :min="MIN_S"
            :max="MAX_S"
            step="5"
            :value="burn.burnSec"
            :disabled="disabled"
            aria-label="Burns for, in seconds"
            class="h-6.5 w-14 rounded border border-cirku-border bg-cirku-panel px-1 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none"
            @change="commitSeconds($event.target as HTMLInputElement)"
          />
          s
        </span>
      </label>
    </template>
  </div>
</template>
