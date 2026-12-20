<script setup lang="ts">
import { computed } from 'vue'
import type { PartInstance, SensorCurveEntry, SensorCurveRecord } from '@cirku/project-format'
import { curveHours } from '@cirku/sim-core'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import {
  CURVE_PRESETS,
  DAY_LENGTHS,
  defaultCurve,
  formatSteps,
  parseSteps,
  previewPoints,
  sensorFieldsOf,
  type CurvePreset,
  type SensorFieldInfo,
} from '@/services/sensorCurves/sensorCurveUi'

/**
 * Sensor value controls (Real Network UI v1, section E; Phase 8 step 8.4): a slider per field
 * while running, and a curve saved in the project.
 */
const props = defineProps<{ part: PartInstance }>()

const projectStore = useProjectStore()
const simStore = useSimulationStore()

const fields = computed(() => sensorFieldsOf(props.part.partId))

function entryFor(info: SensorFieldInfo): SensorCurveEntry | undefined {
  return (projectStore.project.sensorCurves ?? []).find(
    (e) => e.partInstanceId === props.part.id && e.field === info.field,
  )
}

function manualValue(info: SensorFieldInfo): number | undefined {
  return simStore.manualSensorValues[`${props.part.id}|${info.field}`]
}

/** The value the slider shows: its own value, else what the sensor reads now. */
function sliderValue(info: SensorFieldInfo): number {
  const manual = manualValue(info)
  if (manual !== undefined) return manual
  const here = simStore.getSensorTelemetry(props.part)?.environmentHere
  const v = here ? (here as unknown as Record<string, number>)[info.field] : undefined
  return typeof v === 'number' ? v : (info.min + info.max) / 2
}

function onSlider(info: SensorFieldInfo, event: Event) {
  const v = Number((event.target as HTMLInputElement).value)
  void simStore.setSensorValue(props.part.id, info.field, v)
}

function releaseSlider(info: SensorFieldInfo) {
  void simStore.setSensorValue(props.part.id, info.field, null)
}

function save(info: SensorFieldInfo, curve: SensorCurveRecord | null, dayLengthSec?: number) {
  projectStore.run('set_sensor_curve', {
    partInstanceId: props.part.id,
    field: info.field,
    curve,
    ...(dayLengthSec !== undefined ? { dayLengthSec } : {}),
  })
}

function onPreset(info: SensorFieldInfo, event: Event) {
  const preset = (event.target as HTMLSelectElement).value as CurvePreset
  if (preset === 'none') save(info, null)
  else save(info, defaultCurve(preset, info), entryFor(info)?.dayLengthSec ?? 86400)
}

function onDayLength(info: SensorFieldInfo, event: Event) {
  const entry = entryFor(info)
  if (entry) save(info, entry.curve, Number((event.target as HTMLSelectElement).value))
}

/** Changes one number of the curve (`min`, `max`, `start`, ...). */
function onNumber(info: SensorFieldInfo, key: string, event: Event) {
  const entry = entryFor(info)
  const v = Number((event.target as HTMLInputElement).value)
  if (!entry || !Number.isFinite(v)) return
  save(info, { ...entry.curve, [key]: v } as SensorCurveRecord)
}

function onSteps(info: SensorFieldInfo, event: Event) {
  const entry = entryFor(info)
  if (!entry || entry.curve.kind !== 'steps') return
  const steps = parseSteps((event.target as HTMLInputElement).value)
  if (steps.length > 0) save(info, { ...entry.curve, steps })
}

/** Numbers each preset shows, in order. */
function numberFields(curve: SensorCurveRecord): { key: string; label: string }[] {
  switch (curve.kind) {
    case 'dayNight':
      return [
        { key: 'min', label: 'Min' },
        { key: 'max', label: 'Max' },
        { key: 'peakHour', label: 'Peak hour' },
      ]
    case 'dryingSoil':
      return [
        { key: 'start', label: 'Start' },
        { key: 'ratePerHour', label: 'Dries per hour' },
        { key: 'min', label: 'Lowest' },
      ]
    case 'noise':
      return [
        { key: 'base', label: 'Value' },
        { key: 'amount', label: '± amount' },
      ]
    case 'steps':
      return []
  }
}

function numberOf(curve: SensorCurveRecord, key: string): number | string {
  const v = (curve as unknown as Record<string, unknown>)[key]
  return typeof v === 'number' ? v : ''
}

function nowHour(entry: SensorCurveEntry): number {
  return curveHours(Number(simStore.simTimeNs) / 1e9, entry.dayLengthSec)
}

/** The preview starts at "now", so the dot sits on its first point. */
function nowDot(entry: SensorCurveEntry, info: SensorFieldInfo): [number, number] {
  const first = previewPoints(entry.curve, info, nowHour(entry), 200, 40, 1).split(' ')[0]!
  const [x, y] = first.split(',').map(Number)
  return [Math.max(2.5, x ?? 0), y ?? 20]
}

const inputClass =
  'h-7 w-full rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text'
</script>

<template>
  <section v-if="fields.length > 0" class="space-y-3" aria-label="Sensor values">
    <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
      Sensor values
    </h3>

    <div v-for="info in fields" :key="info.field" class="space-y-2">
      <!-- Slider while running: sets the value right away and pauses the curve. -->
      <div v-if="simStore.isLive" class="space-y-1.5">
        <div class="flex items-center justify-between text-xs">
          <span class="text-cirku-muted">{{ info.label }}</span>
          <span class="font-mono font-medium text-cirku-text">
            {{ sliderValue(info).toFixed(info.step < 1 ? 1 : 0) }} {{ info.unit }}
          </span>
        </div>
        <input
          type="range"
          :min="info.min"
          :max="info.max"
          :step="info.step"
          :value="sliderValue(info)"
          :aria-label="`${info.label} value`"
          class="h-1.5 w-full cursor-pointer accent-brand"
          @input="onSlider(info, $event)"
        />
        <button
          v-if="manualValue(info) !== undefined"
          type="button"
          class="text-[11px] text-brand hover:underline"
          @click="releaseSlider(info)"
        >
          {{ entryFor(info) ? 'Back to the curve' : 'Back to the room value' }}
        </button>
      </div>

      <!-- Curve, saved in the project. -->
      <div class="space-y-2 rounded-lg border border-cirku-border bg-cirku-subtle/40 p-2.5">
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="text-cirku-muted">{{ info.label }} curve</span>
          <select
            :value="entryFor(info)?.curve.kind ?? 'none'"
            :aria-label="`${info.label} curve`"
            class="h-7 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
            @change="onPreset(info, $event)"
          >
            <option v-for="p in CURVE_PRESETS" :key="p.value" :value="p.value">
              {{ p.label }}
            </option>
          </select>
        </div>

        <template v-if="entryFor(info)">
          <div class="grid grid-cols-3 gap-2">
            <label
              v-for="n in numberFields(entryFor(info)!.curve)"
              :key="n.key"
              class="space-y-0.5 text-[10.5px] text-cirku-muted"
            >
              <span>{{ n.label }}</span>
              <input
                type="number"
                :value="numberOf(entryFor(info)!.curve, n.key)"
                :class="inputClass"
                @change="onNumber(info, n.key, $event)"
              />
            </label>
          </div>

          <label
            v-if="entryFor(info)!.curve.kind === 'steps'"
            class="block space-y-0.5 text-[10.5px] text-cirku-muted"
          >
            <span>Hour = value, comma separated (repeats every day)</span>
            <input
              type="text"
              :value="
                formatSteps(
                  (entryFor(info)!.curve as Extract<SensorCurveRecord, { kind: 'steps' }>).steps,
                )
              "
              :class="inputClass"
              @change="onSteps(info, $event)"
            />
          </label>

          <div class="flex items-center justify-between gap-2 text-xs">
            <span class="text-cirku-muted">1 day lasts</span>
            <select
              :value="entryFor(info)!.dayLengthSec"
              :aria-label="`${info.label} curve speed`"
              class="h-7 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
              @change="onDayLength(info, $event)"
            >
              <option v-for="d in DAY_LENGTHS" :key="d.value" :value="d.value">
                {{ d.label }}
              </option>
            </select>
          </div>

          <svg
            viewBox="0 0 200 40"
            class="h-10 w-full"
            preserveAspectRatio="none"
            role="img"
            :aria-label="`${info.label} over the next day`"
          >
            <polyline
              :points="previewPoints(entryFor(info)!.curve, info, nowHour(entryFor(info)!))"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              class="text-brand"
              vector-effect="non-scaling-stroke"
            />
            <circle
              v-if="entryFor(info)!.curve.kind !== 'dryingSoil'"
              :cx="nowDot(entryFor(info)!, info)[0]"
              :cy="nowDot(entryFor(info)!, info)[1]"
              r="2.5"
              class="fill-brand"
            />
          </svg>
          <p v-if="simStore.isLive" class="text-[10.5px] text-cirku-muted">
            Curve changes apply on the next Run.
          </p>
        </template>
      </div>
    </div>
  </section>
</template>
