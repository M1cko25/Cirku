<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Box,
  Car,
  ChevronDown,
  CircleDot,
  Check,
  Eye,
  EyeOff,
  Globe,
  Moon,
  PanelLeftClose,
  Pause,
  Pencil,
  Play,
  Plus,
  Sun,
  Trash2,
  Upload,
  User,
} from '@lucide/vue'
import {
  MAX_MOVING_OBJECT_SPEED_MPS,
  MOVING_OBJECT_KINDS,
  resolveMovingObject,
  type DayLengthPreset,
  type EnvironmentZoneRecord,
  type MovingObjectKind,
  type MovingObjectWayBack,
  type PersonLoopMode,
  type PersonSpeedPreset,
  type WalkingPersonRecord,
} from '@cirku/project-format'
import { usePlatform } from '@cirku/ui'
import FireSection from '@/components/world/FireSection.vue'
import WaterSection from '@/components/world/WaterSection.vue'
import SparklineChart from '@/components/world/SparklineChart.vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import {
  createDefaultZonePayload,
  DAY_LENGTH_PRESET_SECONDS,
  DEFAULT_SOIL_MOISTURE_PCT,
  formatHourOfDay,
  getDayNightSettings,
  isDaylightHour,
} from '@/services/worldService'
import { pickModelFileFromDialog } from '@/services/modelImportService'
import { focusMovingObject } from '@/services/movingObjectView'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const platform = usePlatform()
const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const dayNight = computed(() => getDayNightSettings(projectStore.project.environment))
const displayHour = computed(() =>
  simStore.isRunning || simStore.isPaused ? simStore.currentHourOfDay : dayNight.value.startHour,
)
const formattedTime = computed(() => formatHourOfDay(displayHour.value))
const isDaylight = computed(() => isDaylightHour(displayHour.value))

const customDayLengthSec = ref(String(dayNight.value.dayLengthSimSeconds))

const zones = computed(() => projectStore.project.environment.zones ?? [])
const selectedZone = computed<EnvironmentZoneRecord | null>(
  () => zones.value.find((z) => z.id === editorStore.selectedZoneId) ?? null,
)

const people = computed(() => projectStore.project.environment.people ?? [])
const selectedPerson = computed<WalkingPersonRecord | null>(
  () => people.value.find((p) => p.id === editorStore.selectedPersonId) ?? null,
)

const activeSparklineKey = computed(() => selectedZone.value?.id ?? 'global')
const activeSparklineSamples = computed(
  () => simStore.sparklineByZoneId[activeSparklineKey.value] ?? [],
)
const sparklineActive = computed(
  () => (simStore.isRunning || simStore.isPaused) && activeSparklineSamples.value.length > 0,
)

const activeValues = computed(() => {
  const env = projectStore.project.environment
  const z = selectedZone.value
  return {
    temperatureC: z?.fields.temperatureC ?? env.temperatureC,
    humidityPct: z?.fields.humidityPct ?? env.humidityPct,
    lightLux: z?.fields.lightLux ?? env.lightLux,
    soilMoisturePct: z?.fields.soilMoisturePct ?? env.soilMoisturePct ?? DEFAULT_SOIL_MOISTURE_PCT,
  }
})

const selectedZoneDimensions = computed(() => {
  const z = selectedZone.value
  if (!z || z.shape.kind !== 'box') return null
  const sx = Math.abs(z.shape.max[0] - z.shape.min[0]).toFixed(2)
  const sy = Math.abs(z.shape.max[1] - z.shape.min[1]).toFixed(2)
  const sz = Math.abs(z.shape.max[2] - z.shape.min[2]).toFixed(2)
  return `${sx} m × ${sy} m × ${sz} m`
})

function updateDayNightPatch(
  patch: Partial<{
    enabled: boolean
    startHour: number
    dayLengthPreset: DayLengthPreset
    dayLengthSimSeconds: number
  }>,
) {
  const current = dayNight.value
  projectStore.run('update_environment', {
    dayNight: {
      enabled: patch.enabled ?? current.enabled,
      startHour: patch.startHour ?? current.startHour,
      dayLengthPreset: patch.dayLengthPreset ?? current.dayLengthPreset,
      dayLengthSimSeconds: patch.dayLengthSimSeconds ?? current.dayLengthSimSeconds,
    },
  })
}

function onTimeSliderInput(raw: string) {
  const num = Number(raw)
  if (!Number.isFinite(num)) return
  updateDayNightPatch({ startHour: Math.max(0, Math.min(24, num)) })
}

function onDayLengthPresetChange(preset: DayLengthPreset) {
  if (preset === 'custom') {
    const parsed = Number(customDayLengthSec.value)
    const sec = Number.isFinite(parsed) && parsed > 0 ? parsed : dayNight.value.dayLengthSimSeconds
    customDayLengthSec.value = String(sec)
    updateDayNightPatch({ dayLengthPreset: 'custom', dayLengthSimSeconds: sec })
  } else {
    const sec = DAY_LENGTH_PRESET_SECONDS[preset]
    customDayLengthSec.value = String(sec)
    updateDayNightPatch({ dayLengthPreset: preset, dayLengthSimSeconds: sec })
  }
}

function commitCustomDayLength() {
  const parsed = Number(customDayLengthSec.value)
  if (!Number.isFinite(parsed) || parsed <= 0) {
    customDayLengthSec.value = String(dayNight.value.dayLengthSimSeconds)
    return
  }
  updateDayNightPatch({ dayLengthPreset: 'custom', dayLengthSimSeconds: parsed })
}

function addZone() {
  const payload = createDefaultZonePayload(zones.value)
  projectStore.run('add_zone', payload)
  editorStore.selectZone(payload.id)
}

function toggleZoneEnabled(zone: EnvironmentZoneRecord) {
  projectStore.run('update_zone', {
    id: zone.id,
    enabled: zone.enabled === false,
  })
}

function removeZone(id: string) {
  projectStore.run('remove_zone', { id })
  if (editorStore.selectedZoneId === id) {
    editorStore.selectZone(null)
  }
}

function commitZoneName(zone: EnvironmentZoneRecord, value: string) {
  const trimmed = value.trim()
  if (!trimmed || trimmed === zone.name) return
  projectStore.run('update_zone', { id: zone.id, name: trimmed })
}

function updateActiveField(
  key: 'temperatureC' | 'humidityPct' | 'lightLux' | 'soilMoisturePct',
  rawValue: number,
) {
  if (!Number.isFinite(rawValue)) return
  let value = rawValue
  if (key === 'humidityPct' || key === 'soilMoisturePct') {
    value = Math.max(0, Math.min(100, value))
  } else if (key === 'lightLux') {
    value = Math.max(0, value)
  } else if (key === 'temperatureC') {
    value = Math.max(-40, Math.min(80, value))
  }

  const z = selectedZone.value
  if (z) {
    projectStore.run('update_zone', {
      id: z.id,
      fields: { [key]: value },
    })
  } else {
    projectStore.run('update_environment', { [key]: value })
  }
}

const KIND_ICONS = { person: User, car: Car, ball: CircleDot, model: Box } as const
const PRESET_KINDS = ['person', 'car', 'ball'] as const

const selectedKind = computed<MovingObjectKind>(() => selectedPerson.value?.kind ?? 'person')
const selectedInfo = computed(() => MOVING_OBJECT_KINDS[selectedKind.value])
const selectedLook = computed(() =>
  selectedPerson.value
    ? resolveMovingObject(selectedPerson.value, projectStore.project.scene.models ?? [])
    : null,
)
const speedOptions = computed(() =>
  (['slow', 'walk', 'run'] as const).map((value) => ({
    value,
    ...selectedInfo.value.speeds[value],
  })),
)

function addMovingObject(kind: MovingObjectKind) {
  const id = crypto.randomUUID()
  projectStore.run('add_moving_object', { id, kind })
  editorStore.selectPerson(id)
  focusMovingObject(id)
}

/** Pick a 3D file for a new moving object, or as the new look of an existing one. */
async function pickOwnFile(id: string | null) {
  const picked = await pickModelFileFromDialog(platform)
  if (picked) editorStore.openModelImport(picked, { id })
}

function setKind(person: WalkingPersonRecord, select: HTMLSelectElement) {
  const kind = select.value as MovingObjectKind
  if (kind === 'model' && !person.modelId) {
    // The look only changes once a file is imported.
    select.value = selectedKind.value
    void pickOwnFile(person.id)
    return
  }
  projectStore.run('update_moving_object', { id: person.id, kind })
}

// The size slider is logarithmic, so a 20 cm toy car is as easy to set as a 5 m van.
const sizeSlider = computed(() => {
  const { minSizeM, maxSizeM } = selectedInfo.value
  const size = Math.min(maxSizeM, Math.max(minSizeM, selectedLook.value?.sizeM ?? minSizeM))
  return Math.round((Math.log(size / minSizeM) / Math.log(maxSizeM / minSizeM)) * 100)
})
const sizeText = computed(() => {
  const m = selectedLook.value?.sizeM ?? 0
  const value = m < 1 ? `${Math.round(m * 1000) / 10} cm` : `${Math.round(m * 100) / 100} m`
  return `${value} ${selectedInfo.value.sizeWord}`
})

function setSize(person: WalkingPersonRecord, percent: number) {
  if (!Number.isFinite(percent)) return
  const { minSizeM, maxSizeM } = selectedInfo.value
  const raw = minSizeM * (maxSizeM / minSizeM) ** (percent / 100)
  const step = raw < 1 ? 100 : 20
  const sizeM = Math.min(maxSizeM, Math.max(minSizeM, Math.round(raw * step) / step))
  projectStore.run('update_moving_object', { id: person.id, sizeM })
}

function setSpeedValue(person: WalkingPersonRecord, input: HTMLInputElement) {
  const value = Number(input.value)
  if (input.value.trim() === '' || !Number.isFinite(value) || value < 0) {
    input.value = String(person.speedMps)
    return
  }
  const speedMps = Math.min(MAX_MOVING_OBJECT_SPEED_MPS, value)
  input.value = String(speedMps)
  projectStore.run('update_moving_object', { id: person.id, speedMps })
}

function setWayBack(person: WalkingPersonRecord, wayBack: MovingObjectWayBack) {
  projectStore.run('update_moving_object', { id: person.id, wayBack })
}

function togglePersonPaused(person: WalkingPersonRecord) {
  projectStore.run('update_moving_object', { id: person.id, paused: !person.paused })
}

function togglePersonVisible(person: WalkingPersonRecord) {
  projectStore.run('update_moving_object', { id: person.id, visible: !person.visible })
}

function removePerson(id: string) {
  if (editorStore.drawingPathPersonId === id) {
    editorStore.stopDrawingPersonPath()
  }
  projectStore.run('remove_moving_object', { id })
  if (editorStore.selectedPersonId === id) {
    editorStore.selectPerson(null)
  }
}

function commitPersonName(person: WalkingPersonRecord, value: string) {
  const trimmed = value.trim()
  if (!trimmed || trimmed === person.name) return
  projectStore.run('update_moving_object', { id: person.id, name: trimmed })
}

function toggleDrawPath(person: WalkingPersonRecord) {
  if (editorStore.drawingPathPersonId === person.id) {
    editorStore.stopDrawingPersonPath()
  } else {
    editorStore.startDrawingPersonPath(person.id)
  }
}

function setPersonSpeed(person: WalkingPersonRecord, preset: PersonSpeedPreset) {
  projectStore.run('update_moving_object', {
    id: person.id,
    speedPreset: preset,
    speedMps: selectedInfo.value.speeds[preset].mps,
  })
}

function setPersonLoopMode(person: WalkingPersonRecord, loopMode: PersonLoopMode) {
  projectStore.run('update_moving_object', { id: person.id, loopMode })
}

const dayLengthOptions: { value: DayLengthPreset; label: string }[] = [
  { value: '24h', label: 'Real 24 h' },
  { value: '10m', label: '10 min' },
  { value: '1m', label: '1 min' },
  { value: 'custom', label: 'Custom' },
]

const fieldControls = [
  {
    key: 'temperatureC' as const,
    label: 'Temperature',
    unit: '°C',
    min: -10,
    max: 50,
    step: 0.5,
    stroke: '#e0501f',
  },
  {
    key: 'humidityPct' as const,
    label: 'Humidity',
    unit: '%',
    min: 0,
    max: 100,
    step: 1,
    stroke: '#2563eb',
  },
  {
    key: 'lightLux' as const,
    label: 'Light',
    unit: 'lux',
    min: 0,
    max: 2000,
    step: 10,
    stroke: '#d97706',
  },
  {
    key: 'soilMoisturePct' as const,
    label: 'Soil moisture',
    unit: '%',
    min: 0,
    max: 100,
    step: 1,
    stroke: '#16a34a',
  },
]
</script>

<template>
  <aside
    aria-label="World environment, moving objects, water and fire"
    class="flex h-full min-h-0 flex-col bg-cirku-panel select-none"
  >
    <!-- Header -->
    <div class="flex shrink-0 items-center justify-between border-b border-cirku-border px-3 py-3">
      <div class="flex items-baseline gap-2">
        <h2 class="text-[14px] font-semibold text-cirku-text">World</h2>
        <span class="text-[11px] text-cirku-muted">
          {{ zones.length }} {{ zones.length === 1 ? 'zone' : 'zones' }}
        </span>
      </div>
      <button
        type="button"
        aria-label="Collapse left panel"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.setLeftCollapsed(true)"
      >
        <PanelLeftClose class="size-3.5" />
      </button>
    </div>

    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
      <!-- 1. Time of day (Section A) -->
      <section class="space-y-2.5" aria-label="Time of day">
        <div class="flex items-center justify-between">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
            Time of day
          </h3>
          <div class="flex items-center gap-1.5 font-mono text-xs font-semibold text-cirku-text">
            <Sun v-if="isDaylight" class="size-3.5 text-amber-500" aria-hidden="true" />
            <Moon v-else class="size-3.5 text-indigo-400" aria-hidden="true" />
            <span>{{ formattedTime }}</span>
          </div>
        </div>

        <input
          type="range"
          min="0"
          max="24"
          step="0.25"
          aria-label="Time of day (hours)"
          :value="displayHour"
          class="h-1.5 w-full cursor-pointer accent-brand"
          @input="onTimeSliderInput(($event.target as HTMLInputElement).value)"
        />

        <div class="space-y-1.5">
          <div class="flex items-center justify-between text-[11px] text-cirku-muted">
            <span>Day length</span>
          </div>
          <div class="grid grid-cols-4 gap-1">
            <button
              v-for="opt in dayLengthOptions"
              :key="opt.value"
              type="button"
              :aria-pressed="dayNight.dayLengthPreset === opt.value"
              :class="[
                'rounded-md border px-1.5 py-1 text-[10.5px] font-medium transition-colors',
                dayNight.dayLengthPreset === opt.value
                  ? 'border-brand bg-brand-subtle text-brand'
                  : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
              ]"
              @click="onDayLengthPresetChange(opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>

          <div
            v-if="dayNight.dayLengthPreset === 'custom'"
            class="flex items-center justify-between gap-2 pt-0.5"
          >
            <span class="text-[11px] text-cirku-muted">Cycle (seconds)</span>
            <input
              v-model="customDayLengthSec"
              type="number"
              min="1"
              step="1"
              aria-label="Custom day length in seconds"
              class="h-7 w-24 rounded-md border border-cirku-border bg-cirku-panel px-2 text-right font-mono text-xs text-cirku-text focus:border-brand focus:outline-none"
              @blur="commitCustomDayLength"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
            />
          </div>
        </div>

        <div class="flex items-center justify-between pt-0.5">
          <span class="text-xs text-cirku-text">Day/night cycle</span>
          <Switch
            :model-value="dayNight.enabled"
            aria-label="Day/night cycle"
            @update:model-value="updateDayNightPatch({ enabled: Boolean($event) })"
          />
        </div>
      </section>

      <Separator class="bg-cirku-border" />

      <!-- 2. Zones list (Section A) -->
      <section class="space-y-2" aria-label="Environment zones">
        <div class="flex items-center justify-between">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Zones</h3>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2 py-0.5 text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle"
            @click="addZone"
          >
            <Plus class="size-3" />
            <span>Add zone</span>
          </button>
        </div>

        <ul class="space-y-0.5" role="listbox" aria-label="Zones list">
          <!-- Global ambient baseline row -->
          <li>
            <div
              role="option"
              :aria-selected="selectedZone === null"
              :class="[
                'flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors',
                selectedZone === null
                  ? 'bg-brand-subtle font-medium text-brand'
                  : 'text-cirku-text hover:bg-cirku-subtle',
              ]"
              @click="editorStore.selectZone(null)"
            >
              <Globe class="size-3.5 shrink-0 opacity-80" />
              <span class="min-w-0 flex-1 truncate">Global ambient</span>
            </div>
          </li>

          <!-- Spatial zones -->
          <li v-for="zone in zones" :key="zone.id">
            <div
              role="option"
              :aria-selected="editorStore.selectedZoneId === zone.id"
              :class="[
                'group flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors',
                editorStore.selectedZoneId === zone.id
                  ? 'bg-brand-subtle font-medium text-brand'
                  : 'text-cirku-text hover:bg-cirku-subtle',
                zone.enabled === false && 'opacity-50',
              ]"
              @click="editorStore.selectZone(zone.id)"
            >
              <Box class="size-3.5 shrink-0 opacity-80" />
              <span class="min-w-0 flex-1 truncate">{{ zone.name }}</span>
              <button
                type="button"
                :aria-label="
                  zone.enabled === false ? `Enable ${zone.name}` : `Disable ${zone.name}`
                "
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted hover:bg-cirku-panel hover:text-cirku-text"
                @click.stop="toggleZoneEnabled(zone)"
              >
                <EyeOff v-if="zone.enabled === false" class="size-3" />
                <Eye v-else class="size-3" />
              </button>
              <button
                type="button"
                :aria-label="`Delete ${zone.name}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted hover:bg-red-50 hover:text-status-error"
                @click.stop="removeZone(zone.id)"
              >
                <Trash2 class="size-3" />
              </button>
            </div>
          </li>
        </ul>

        <!-- Selected zone metadata & 3D resize hint -->
        <div
          v-if="selectedZone"
          class="space-y-1.5 rounded-md border border-cirku-border bg-cirku-subtle/50 p-2"
        >
          <input
            type="text"
            :value="selectedZone.name"
            aria-label="Zone name"
            class="h-6.5 w-full rounded border border-cirku-border bg-cirku-panel px-2 text-xs font-medium text-cirku-text focus:border-brand focus:outline-none"
            @blur="commitZoneName(selectedZone, ($event.target as HTMLInputElement).value)"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
          />
          <div class="flex items-center justify-between text-[10.5px] text-cirku-muted">
            <span>{{ selectedZoneDimensions ?? 'Sphere zone' }}</span>
            <span>Drag orange handles in 3D</span>
          </div>
        </div>
      </section>

      <!-- 3. Zone values: Temp / Humidity / Light / Soil with sliders, number fields, 60s sparklines -->
      <section class="space-y-2.5" aria-label="Zone values">
        <div class="flex items-center justify-between">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
            {{ selectedZone ? `${selectedZone.name} values` : 'Global values' }}
          </h3>
          <span v-if="simStore.isRunning" class="text-[10px] font-medium text-status-run">
            Live · 60 s
          </span>
        </div>

        <div v-for="ctrl in fieldControls" :key="ctrl.key" class="space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-cirku-text">{{ ctrl.label }}</span>
            <div class="flex items-center gap-1.5">
              <SparklineChart
                :values="activeSparklineSamples.map((s) => s[ctrl.key])"
                :min="ctrl.min"
                :max="ctrl.max"
                :stroke="ctrl.stroke"
                :active="sparklineActive"
              />
              <div
                class="flex h-6.5 w-20 items-center rounded border border-cirku-border bg-cirku-panel px-1.5 focus-within:border-brand"
              >
                <input
                  type="number"
                  :min="ctrl.min"
                  :max="ctrl.max"
                  :step="ctrl.step"
                  :value="Math.round(activeValues[ctrl.key] * 10) / 10"
                  :aria-label="`${ctrl.label} (${ctrl.unit})`"
                  class="w-full min-w-0 bg-transparent text-right font-mono text-[11px] text-cirku-text focus:outline-none"
                  @change="
                    updateActiveField(ctrl.key, Number(($event.target as HTMLInputElement).value))
                  "
                />
                <span class="ml-0.5 shrink-0 font-mono text-[10px] text-cirku-muted">
                  {{ ctrl.unit }}
                </span>
              </div>
            </div>
          </div>

          <input
            type="range"
            :min="ctrl.min"
            :max="ctrl.max"
            :step="ctrl.step"
            :value="activeValues[ctrl.key]"
            :aria-label="`${ctrl.label} slider`"
            class="h-1.5 w-full cursor-pointer accent-brand"
            @input="updateActiveField(ctrl.key, Number(($event.target as HTMLInputElement).value))"
          />
        </div>
      </section>

      <Separator class="bg-cirku-border" />

      <!-- 4. Moving objects (Moving Objects v1) -->
      <section class="space-y-2.5" aria-label="Moving objects">
        <div class="flex items-center justify-between">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
            Moving objects
          </h3>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <button
                type="button"
                class="inline-flex items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2 py-0.5 text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle"
              >
                <Plus class="size-3" />
                <span>Add object</span>
                <ChevronDown class="size-3 text-cirku-muted" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-44">
              <DropdownMenuItem
                v-for="kind in PRESET_KINDS"
                :key="kind"
                @select="addMovingObject(kind)"
              >
                <component :is="KIND_ICONS[kind]" class="size-3.5" />
                <span>{{ MOVING_OBJECT_KINDS[kind].label }}</span>
              </DropdownMenuItem>
              <template v-if="!projectStore.readOnly">
                <DropdownMenuSeparator />
                <DropdownMenuItem @select="void pickOwnFile(null)">
                  <Upload class="size-3.5" />
                  <span>Your own 3D file…</span>
                </DropdownMenuItem>
              </template>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div
          v-if="people.length === 0"
          class="rounded-md border border-dashed border-cirku-border bg-cirku-subtle/40 px-2.5 py-3 text-center text-[11px] text-cirku-muted"
        >
          Nothing moves here yet. Add a person, car or ball to test motion and distance sensors.
        </div>

        <ul v-else class="space-y-0.5" role="listbox" aria-label="Moving objects list">
          <li v-for="person in people" :key="person.id">
            <div
              role="option"
              :aria-selected="editorStore.selectedPersonId === person.id"
              :class="[
                'flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors',
                editorStore.selectedPersonId === person.id
                  ? 'bg-brand-subtle font-medium text-brand'
                  : 'text-cirku-text hover:bg-cirku-subtle',
                !person.visible && 'opacity-50',
              ]"
              @click="editorStore.selectPerson(person.id)"
              @dblclick="focusMovingObject(person.id)"
            >
              <component
                :is="KIND_ICONS[person.kind ?? 'person']"
                class="size-3.5 shrink-0 opacity-80"
              />
              <span class="min-w-0 flex-1 truncate">{{ person.name }}</span>
              <button
                type="button"
                :aria-label="person.paused ? `Resume ${person.name}` : `Pause ${person.name}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted hover:bg-cirku-panel hover:text-cirku-text"
                @click.stop="togglePersonPaused(person)"
              >
                <Play v-if="person.paused" class="size-3" />
                <Pause v-else class="size-3" />
              </button>
              <button
                type="button"
                :aria-label="person.visible ? `Hide ${person.name}` : `Show ${person.name}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted hover:bg-cirku-panel hover:text-cirku-text"
                @click.stop="togglePersonVisible(person)"
              >
                <EyeOff v-if="!person.visible" class="size-3" />
                <Eye v-else class="size-3" />
              </button>
              <button
                type="button"
                :aria-label="`Delete ${person.name}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted hover:bg-red-50 hover:text-status-error"
                @click.stop="removePerson(person.id)"
              >
                <Trash2 class="size-3" />
              </button>
            </div>
          </li>
        </ul>

        <!-- Selected person controls: Draw path, Speed, Loop / back-and-forth -->
        <div
          v-if="selectedPerson"
          class="space-y-2.5 rounded-md border border-cirku-border bg-cirku-subtle/50 p-2.5"
        >
          <input
            type="text"
            :value="selectedPerson.name"
            aria-label="Object name"
            class="h-6.5 w-full rounded border border-cirku-border bg-cirku-panel px-2 text-xs font-medium text-cirku-text focus:border-brand focus:outline-none"
            @blur="commitPersonName(selectedPerson, ($event.target as HTMLInputElement).value)"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
          />

          <label class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
            <span>Looks like</span>
            <select
              :value="selectedKind"
              class="h-7 w-36 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
              @change="setKind(selectedPerson, $event.target as HTMLSelectElement)"
            >
              <option v-for="kind in PRESET_KINDS" :key="kind" :value="kind">
                {{ MOVING_OBJECT_KINDS[kind].label }}
              </option>
              <option v-if="!projectStore.readOnly || selectedPerson.modelId" value="model">
                {{ selectedPerson.modelId ? 'Own 3D file' : 'Own 3D file…' }}
              </option>
            </select>
          </label>

          <div class="flex items-center justify-between gap-2">
            <button
              type="button"
              :aria-pressed="editorStore.drawingPathPersonId === selectedPerson.id"
              :class="[
                'inline-flex h-7 flex-1 items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors',
                editorStore.drawingPathPersonId === selectedPerson.id
                  ? 'border-brand bg-brand text-white'
                  : 'border-cirku-border bg-cirku-panel text-cirku-text hover:bg-cirku-subtle',
              ]"
              @click="toggleDrawPath(selectedPerson)"
            >
              <Check
                v-if="editorStore.drawingPathPersonId === selectedPerson.id"
                class="size-3.5"
              />
              <Pencil v-else class="size-3.5" />
              <span>
                {{
                  editorStore.drawingPathPersonId === selectedPerson.id
                    ? 'Done drawing'
                    : 'Draw path'
                }}
              </span>
            </button>
            <span class="shrink-0 font-mono text-[10.5px] text-cirku-muted">
              {{ selectedPerson.waypoints.length }} pts
            </span>
          </div>

          <p
            v-if="editorStore.drawingPathPersonId === selectedPerson.id"
            class="rounded bg-brand-subtle px-2 py-1 text-[10.5px] leading-snug text-brand"
          >
            Click on the floor to add points · Enter to finish · Drag dots to adjust · Right-click a
            dot to delete.
          </p>

          <div class="space-y-1">
            <div class="flex items-center justify-between">
              <span class="text-[11px] text-cirku-muted">Speed</span>
              <label class="flex items-center gap-1 font-mono text-[10.5px] text-cirku-muted">
                <input
                  type="number"
                  min="0"
                  :max="MAX_MOVING_OBJECT_SPEED_MPS"
                  step="0.1"
                  :value="selectedPerson.speedMps"
                  aria-label="Speed in metres per second"
                  class="h-6 w-14 rounded border border-cirku-border bg-cirku-panel px-1.5 text-right text-[11px] text-cirku-text focus:border-brand focus:outline-none"
                  @change="setSpeedValue(selectedPerson, $event.target as HTMLInputElement)"
                />
                <span>m/s</span>
              </label>
            </div>
            <div class="grid grid-cols-3 gap-1">
              <button
                v-for="opt in speedOptions"
                :key="opt.value"
                type="button"
                :aria-pressed="selectedPerson.speedMps === opt.mps"
                :class="[
                  'rounded-md border px-1.5 py-1 text-[11px] font-medium transition-colors',
                  selectedPerson.speedMps === opt.mps
                    ? 'border-brand bg-brand-subtle text-brand'
                    : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
                ]"
                @click="setPersonSpeed(selectedPerson, opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <div class="space-y-1">
            <span class="text-[11px] text-cirku-muted">Path mode</span>
            <div class="grid grid-cols-2 gap-1">
              <button
                type="button"
                :aria-pressed="selectedPerson.loopMode === 'loop'"
                :class="[
                  'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                  selectedPerson.loopMode === 'loop'
                    ? 'border-brand bg-brand-subtle text-brand'
                    : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
                ]"
                @click="setPersonLoopMode(selectedPerson, 'loop')"
              >
                Loop
              </button>
              <button
                type="button"
                :aria-pressed="selectedPerson.loopMode === 'ping-pong'"
                :class="[
                  'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                  selectedPerson.loopMode === 'ping-pong'
                    ? 'border-brand bg-brand-subtle text-brand'
                    : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
                ]"
                @click="setPersonLoopMode(selectedPerson, 'ping-pong')"
              >
                Back-and-forth
              </button>
            </div>
          </div>

          <div
            v-if="selectedInfo.canReverse && selectedPerson.loopMode === 'ping-pong'"
            class="space-y-1"
          >
            <span class="text-[11px] text-cirku-muted">On the way back</span>
            <div class="grid grid-cols-2 gap-1">
              <button
                v-for="opt in [
                  { value: 'reverse' as const, label: 'Reverse' },
                  { value: 'turn' as const, label: 'Turn around' },
                ]"
                :key="opt.value"
                type="button"
                :aria-pressed="selectedLook?.wayBack === opt.value"
                :class="[
                  'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                  selectedLook?.wayBack === opt.value
                    ? 'border-brand bg-brand-subtle text-brand'
                    : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
                ]"
                @click="setWayBack(selectedPerson, opt.value)"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>

          <div class="space-y-1">
            <div class="flex items-center justify-between text-[11px] text-cirku-muted">
              <span>Size</span>
              <span class="font-mono text-[10.5px] text-cirku-text">{{ sizeText }}</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              :value="sizeSlider"
              aria-label="Object size"
              :aria-valuetext="sizeText"
              class="h-1.5 w-full cursor-pointer accent-brand"
              @change="setSize(selectedPerson, Number(($event.target as HTMLInputElement).value))"
            />
          </div>

          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] text-cirku-muted">Gives off heat (PIR sees it)</span>
            <Switch
              :model-value="selectedLook?.warm ?? false"
              aria-label="Gives off heat"
              @update:model-value="
                projectStore.run('update_moving_object', {
                  id: selectedPerson.id,
                  warm: Boolean($event),
                })
              "
            />
          </div>
        </div>
      </section>

      <Separator class="bg-cirku-border" />

      <!-- 5. Water (Water Simulation v1) -->
      <WaterSection />

      <Separator class="bg-cirku-border" />

      <!-- 6. Fire and smoke (Fire and Smoke Simulation v1) -->
      <FireSection />
    </div>
  </aside>
</template>
