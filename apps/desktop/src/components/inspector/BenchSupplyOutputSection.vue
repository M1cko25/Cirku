<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PartInstance } from '@cirku/project-format'
import LiveReadingTile from '@/components/inspector/LiveReadingTile.vue'
import { Switch } from '@/components/ui/switch'
import {
  BENCH_SUPPLY_I_MAX,
  BENCH_SUPPLY_I_STEP,
  BENCH_SUPPLY_QUICK_VOLTAGES,
  BENCH_SUPPLY_V_MAX,
  BENCH_SUPPLY_V_STEP,
  clampBenchCurrent,
  clampBenchVoltage,
  formatBenchAmps,
  formatBenchVolts,
  formatBenchWatts,
  parseBenchQuantity,
} from '@/services/benchSupply'
import { useSimulationStore } from '@/stores/simulation'

/**
 * Bench Power Supply v1 "Output" section: voltage and current limit (slider + number field),
 * output switch, 3.3 / 5 / 9 / 12 V quick buttons and the live V · A · W tiles with a CV / CC badge.
 * Changes apply live while running and are undoable project edits when stopped.
 */
const props = defineProps<{
  part: PartInstance
}>()

const simStore = useSimulationStore()

const settings = computed(() => simStore.getBenchSupplySettings(props.part))
const live = computed(() =>
  simStore.isEditingLocked ? simStore.benchSupplyById[props.part.id] : undefined,
)

const voltageDraft = ref('')
const currentDraft = ref('')
const voltageInvalid = ref(false)
const currentInvalid = ref(false)
/** Slider positions while dragging when stopped (the project edit happens on release). */
const sliderVoltage = ref<number | null>(null)
const sliderCurrent = ref<number | null>(null)

watch(
  settings,
  (next) => {
    voltageDraft.value = formatBenchVolts(next.vSet)
    currentDraft.value = formatBenchAmps(next.iLimit)
    voltageInvalid.value = false
    currentInvalid.value = false
  },
  { immediate: true },
)

const shownVoltage = computed(() => sliderVoltage.value ?? settings.value.vSet)
const shownCurrent = computed(() => sliderCurrent.value ?? settings.value.iLimit)

function apply(patch: { vSet?: number; iLimit?: number; outputOn?: boolean }) {
  void simStore.setBenchSupplySetting(props.part.id, patch)
}

function onVoltageSlider(event: Event, commit: boolean) {
  const value = clampBenchVoltage(Number((event.target as HTMLInputElement).value))
  if (simStore.isEditingLocked) {
    apply({ vSet: value })
    return
  }
  sliderVoltage.value = commit ? null : value
  voltageDraft.value = formatBenchVolts(value)
  if (commit) apply({ vSet: value })
}

function onCurrentSlider(event: Event, commit: boolean) {
  const value = clampBenchCurrent(Number((event.target as HTMLInputElement).value))
  if (simStore.isEditingLocked) {
    apply({ iLimit: value })
    return
  }
  sliderCurrent.value = commit ? null : value
  currentDraft.value = formatBenchAmps(value)
  if (commit) apply({ iLimit: value })
}

function commitVoltage() {
  const parsed = parseBenchQuantity(voltageDraft.value, 'V')
  if (parsed === null) {
    voltageInvalid.value = true
    return
  }
  const value = clampBenchVoltage(parsed)
  voltageDraft.value = formatBenchVolts(value)
  if (value !== settings.value.vSet) apply({ vSet: value })
}

function commitCurrent() {
  const parsed = parseBenchQuantity(currentDraft.value, 'A')
  if (parsed === null) {
    currentInvalid.value = true
    return
  }
  const value = clampBenchCurrent(parsed)
  currentDraft.value = formatBenchAmps(value)
  if (value !== settings.value.iLimit) apply({ iLimit: value })
}

function revertVoltage(event: KeyboardEvent) {
  voltageDraft.value = formatBenchVolts(settings.value.vSet)
  voltageInvalid.value = false
  ;(event.target as HTMLInputElement | null)?.blur()
}

function revertCurrent(event: KeyboardEvent) {
  currentDraft.value = formatBenchAmps(settings.value.iLimit)
  currentInvalid.value = false
  ;(event.target as HTMLInputElement | null)?.blur()
}

function quickLabel(volts: number): string {
  return `${volts} V`
}

const fieldClass = (invalid: boolean) => [
  'h-7 w-[112px] shrink-0 rounded-md border bg-cirku-panel px-2 text-right font-mono text-xs transition-colors outline-none',
  invalid
    ? 'border-status-error bg-red-50/70 text-status-error focus:border-status-error focus:ring-2 focus:ring-status-error/20'
    : 'border-cirku-border text-cirku-text focus:border-brand focus:ring-2 focus:ring-brand/15',
]
</script>

<template>
  <section aria-label="Output" class="space-y-3">
    <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Output</h3>

    <!-- Voltage: slider + number field -->
    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs text-cirku-text">Voltage</span>
        <input
          v-model="voltageDraft"
          type="text"
          inputmode="decimal"
          aria-label="Voltage"
          :aria-invalid="voltageInvalid"
          :class="fieldClass(voltageInvalid)"
          @input="voltageInvalid = false"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent="revertVoltage"
          @blur="commitVoltage"
        />
      </div>
      <input
        type="range"
        min="0"
        :max="BENCH_SUPPLY_V_MAX"
        :step="BENCH_SUPPLY_V_STEP"
        :value="shownVoltage"
        aria-label="Voltage slider"
        class="h-1.5 w-full cursor-pointer accent-brand"
        @input="onVoltageSlider($event, false)"
        @change="onVoltageSlider($event, true)"
      />
    </div>

    <!-- Current limit: slider + number field -->
    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs text-cirku-text">Current limit</span>
        <input
          v-model="currentDraft"
          type="text"
          inputmode="decimal"
          aria-label="Current limit"
          :aria-invalid="currentInvalid"
          :class="fieldClass(currentInvalid)"
          @input="currentInvalid = false"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent="revertCurrent"
          @blur="commitCurrent"
        />
      </div>
      <input
        type="range"
        min="0"
        :max="BENCH_SUPPLY_I_MAX"
        :step="BENCH_SUPPLY_I_STEP"
        :value="shownCurrent"
        aria-label="Current limit slider"
        class="h-1.5 w-full cursor-pointer accent-brand"
        @input="onCurrentSlider($event, false)"
        @change="onCurrentSlider($event, true)"
      />
    </div>

    <!-- Output on/off -->
    <div class="flex items-center justify-between gap-2">
      <span class="text-xs text-cirku-text">Output</span>
      <Switch
        :model-value="settings.outputOn"
        aria-label="Output"
        @update:model-value="apply({ outputOn: $event })"
      />
    </div>

    <!-- Quick buttons (voltage only) -->
    <div class="grid grid-cols-4 gap-1.5">
      <button
        v-for="volts in BENCH_SUPPLY_QUICK_VOLTAGES"
        :key="volts"
        type="button"
        :aria-pressed="Math.abs(settings.vSet - volts) < 1e-6"
        :class="[
          'inline-flex h-7 items-center justify-center rounded-md border font-mono text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand/20',
          Math.abs(settings.vSet - volts) < 1e-6
            ? 'border-brand bg-brand-subtle text-brand'
            : 'border-cirku-border bg-cirku-panel text-cirku-text hover:bg-cirku-subtle',
        ]"
        @click="apply({ vSet: volts })"
      >
        {{ quickLabel(volts) }}
      </button>
    </div>

    <!-- Live block while running: V · A · W tiles and the CV / CC badge -->
    <div v-if="live" class="space-y-2" aria-label="Live output">
      <div class="flex items-center justify-between">
        <span class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
          Live
        </span>
        <span
          v-if="live.mode === 'cv'"
          class="rounded-full bg-status-run-subtle px-2 py-0.5 text-[10px] font-semibold text-status-run"
        >
          CV
        </span>
        <span
          v-else-if="live.mode === 'cc'"
          class="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-status-error"
        >
          CC
        </span>
      </div>
      <div class="grid grid-cols-3 gap-2">
        <LiveReadingTile label="Voltage" :value="live.voltage.toFixed(2)" unit="V" />
        <LiveReadingTile label="Current" :value="live.current.toFixed(3)" unit="A" />
        <LiveReadingTile label="Power" :value="(live.voltage * live.current).toFixed(2)" unit="W" />
      </div>
      <p class="sr-only">
        {{ formatBenchVolts(live.voltage) }} · {{ formatBenchAmps(live.current) }} ·
        {{ formatBenchWatts(live.voltage * live.current) }}
      </p>
    </div>
  </section>
</template>
