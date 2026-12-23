<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import {
  ArrowRight,
  Container,
  ChevronDown,
  Droplet,
  Droplets,
  FlaskConical,
  Plus,
  Sprout,
  Trash2,
  Waves,
} from '@lucide/vue'
import {
  DEFAULT_RAIN_HOUR_SEC,
  tankCapacityL,
  type WaterEnd,
  type WaterHose,
  type WaterItem,
  type WaterItemKind,
  type WaterLeak,
  type WaterRain,
  type WaterTank,
} from '@cirku/project-format'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import {
  ADD_DIRT_NTU,
  ADD_SALT_PPT,
  addWaterL,
  formatLitres,
  waterItemReading,
} from '@/services/waterView'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

/** World panel, "Water" (Water Simulation v1, A). */

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const water = computed(() => projectStore.project.environment.water)
const items = computed(() => water.value?.items ?? [])
const hoses = computed(() => water.value?.hoses ?? [])
const rain = computed<WaterRain>(() => water.value?.rain ?? 'off')
const rainHourSec = computed(() => water.value?.rainHourSec ?? DEFAULT_RAIN_HOUR_SEC)
const liveState = computed(() => (simStore.isLive ? simStore.waterState : null))

const selected = computed<WaterItem | null>(
  () => items.value.find((i) => i.id === editorStore.selectedWaterItemId) ?? null,
)
const selectedLive = computed(() =>
  selected.value ? (liveState.value?.items[selected.value.id] ?? null) : null,
)

// The section sits low in the panel: something picked in the 3D view must not stay out of sight.
const details = useTemplateRef<HTMLElement>('details')
const list = useTemplateRef<HTMLElement>('list')
watch(
  () => editorStore.selectedWaterItemId ?? editorStore.selectedHoseId,
  async (id) => {
    if (!id) return
    await nextTick()
    const target = details.value ?? list.value
    target?.scrollIntoView?.({ block: 'nearest' })
  },
  { immediate: true, flush: 'post' },
)

const KINDS: Readonly<Record<WaterItemKind, { label: string; icon: typeof Droplet }>> = {
  tank: { label: 'Water tank', icon: Container },
  pot: { label: 'Plant pot', icon: Sprout },
  tap: { label: 'Water tap', icon: Droplet },
}
const KIND_ORDER = ['tank', 'pot', 'tap'] as const

const RAIN_OPTIONS: readonly { value: WaterRain; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'light', label: 'Light' },
  { value: 'medium', label: 'Medium' },
  { value: 'heavy', label: 'Heavy' },
]
const RAIN_HOURS = [
  { value: 10, label: '10 s' },
  { value: 60, label: '1 min' },
  { value: 600, label: '10 min' },
  { value: 3600, label: '1 h (real)' },
]
const rainHourOptions = computed(() =>
  RAIN_HOURS.some((o) => o.value === rainHourSec.value)
    ? RAIN_HOURS
    : [...RAIN_HOURS, { value: rainHourSec.value, label: `${rainHourSec.value} s` }],
)
const LEAKS: readonly { value: WaterLeak; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 'drip', label: 'Drip' },
  { value: 'hole', label: 'Hole' },
]
const DRYING = [
  { value: 'off', label: 'Off' },
  { value: 'slow', label: 'Slow' },
  { value: 'fast', label: 'Fast' },
] as const

const optionClass = (on: boolean) => [
  'rounded-md border px-1.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
  on
    ? 'border-brand bg-brand-subtle text-brand'
    : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
]
const liveButtonClass =
  'inline-flex h-7 items-center justify-center gap-1 rounded-md border border-cirku-border bg-cirku-panel text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle'

function addItem(kind: WaterItemKind) {
  const id = crypto.randomUUID()
  projectStore.run('add_water_item', { id, kind })
  editorStore.selectWaterItem(id)
  focusItem(id)
}

function focusItem(id: string) {
  const item = items.value.find((i) => i.id === id)
  if (!item) return
  const [x, y, z] = item.position
  const size = item.kind === 'tap' ? 0.2 : Math.max(item.widthM, item.heightM)
  editorStore.requestCameraFocus([x, y, z], Math.max(0.7, size * 4))
}

function removeItem(id: string) {
  projectStore.run('remove_water_item', { id })
}

function update(id: string, patch: Partial<Record<string, unknown>>) {
  projectStore.run('update_water_item', { id, ...patch })
}

function commitName(item: WaterItem, input: HTMLInputElement) {
  const name = input.value.trim()
  if (!name) input.value = item.name
  else if (name !== item.name) update(item.id, { name })
}

/** A number field: out of range goes to the nearest limit, nonsense goes back. */
function commitNumber(
  item: WaterItem,
  key: string,
  input: HTMLInputElement,
  factor: number,
  min: number,
  max: number,
) {
  const value = Number(input.value)
  if (input.value.trim() === '' || !Number.isFinite(value)) {
    input.value = String(shown((item as unknown as Record<string, number>)[key] ?? 0, factor))
    return
  }
  const clamped = Math.min(max, Math.max(min, value))
  input.value = String(clamped)
  update(item.id, { [key]: clamped / factor })
}

const shown = (value: number, factor: number) => Math.round(value * factor * 10) / 10

const sizeFields = computed(() => {
  const item = selected.value
  if (!item || item.kind === 'tap') return []
  if (item.kind === 'pot' || item.shape === 'round') {
    return [
      { key: 'widthM', label: 'Diameter in centimetres', value: item.widthM },
      { key: 'heightM', label: 'Height in centimetres', value: item.heightM },
    ]
  }
  return [
    { key: 'widthM', label: 'Width in centimetres', value: item.widthM },
    { key: 'depthM', label: 'Depth in centimetres', value: item.depthM },
    { key: 'heightM', label: 'Height in centimetres', value: item.heightM },
  ]
})

// A slider shows its value while it moves and becomes one undo step when it is let go.
const draft = ref<{ id: string; key: string; value: number } | null>(null)
function slide(item: WaterItem, key: string, stored: number): number {
  const d = draft.value
  return d && d.id === item.id && d.key === key ? d.value : stored
}
function onSlide(item: WaterItem, key: string, event: Event) {
  draft.value = { id: item.id, key, value: Number((event.target as HTMLInputElement).value) }
}
function commitSlide(item: WaterItem, key: string, toStored: (value: number) => number = (v) => v) {
  const d = draft.value
  draft.value = null
  if (d && d.id === item.id && d.key === key) update(item.id, { [key]: toStored(d.value) })
}

const fillPct = (tank: WaterTank) =>
  slide(tank, 'litres', Math.round((tank.litres / tankCapacityL(tank)) * 100))
const fillText = (tank: WaterTank) =>
  `${formatLitres((fillPct(tank) / 100) * tankCapacityL(tank))} L (${fillPct(tank)} %)`

function endName(end: WaterEnd): string {
  if (end.kind === 'floor') return 'Floor'
  const list = end.kind === 'item' ? items.value : projectStore.project.parts
  return list.find((x) => x.id === end.id)?.name ?? end.id
}

function hoseReading(hose: WaterHose): string {
  if (!liveState.value) return ''
  const lpm = liveState.value.hoses[hose.id] ?? 0
  return lpm > 0 ? `${lpm.toFixed(1)} L/min` : 'no flow'
}

const drawingFromSelected = computed(() => {
  const from = editorStore.drawingHose?.from
  return from?.kind === 'item' && from.id === selected.value?.id
})

function toggleDrawHose(item: WaterItem) {
  if (drawingFromSelected.value) editorStore.stopDrawingHose()
  else editorStore.startDrawingHose({ kind: 'item', id: item.id })
}

function setLeak(item: WaterTank, leak: WaterLeak) {
  if (simStore.isLive) void simStore.waterAction(item.id, { kind: 'leak', leak })
  else update(item.id, { leak })
}
</script>

<template>
  <section class="space-y-2.5" aria-label="Water">
    <div class="flex items-center justify-between">
      <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Water</h3>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            :disabled="simStore.isLive"
            class="inline-flex items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2 py-0.5 text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Plus class="size-3" />
            <span>Add</span>
            <ChevronDown class="size-3 text-cirku-muted" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="w-40">
          <DropdownMenuItem v-for="kind in KIND_ORDER" :key="kind" @select="addItem(kind)">
            <component :is="KINDS[kind].icon" class="size-3.5" />
            <span>{{ KINDS[kind].label }}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>

    <div
      v-if="items.length === 0"
      class="rounded-md border border-dashed border-cirku-border bg-cirku-subtle/40 px-2.5 py-3 text-center text-[11px] text-cirku-muted"
    >
      No water yet. Add a tank, a plant pot or a tap to test pumps, level, rain and water quality
      sensors.
    </div>

    <ul v-else ref="list" class="space-y-0.5" role="listbox" aria-label="Tanks, pots and taps">
      <li v-for="item in items" :key="item.id">
        <div
          role="option"
          :aria-selected="editorStore.selectedWaterItemId === item.id"
          :class="[
            'flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors',
            editorStore.selectedWaterItemId === item.id
              ? 'bg-brand-subtle font-medium text-brand'
              : 'text-cirku-text hover:bg-cirku-subtle',
          ]"
          @click="editorStore.selectWaterItem(item.id)"
          @dblclick="focusItem(item.id)"
        >
          <component :is="KINDS[item.kind].icon" class="size-3.5 shrink-0 opacity-80" />
          <span class="min-w-0 flex-1 truncate">{{ item.name }}</span>
          <span class="shrink-0 font-mono text-[10.5px] text-cirku-muted">
            {{ waterItemReading(item, liveState?.items[item.id]) }}
          </span>
          <button
            v-if="!simStore.isLive"
            type="button"
            :aria-label="`Delete ${item.name}`"
            class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted hover:bg-red-50 hover:text-status-error"
            @click.stop="removeItem(item.id)"
          >
            <Trash2 class="size-3" />
          </button>
        </div>
      </li>
    </ul>

    <ul v-if="hoses.length > 0" class="space-y-0.5" role="listbox" aria-label="Hoses">
      <li v-for="hose in hoses" :key="hose.id">
        <div
          role="option"
          :aria-selected="editorStore.selectedHoseId === hose.id"
          :class="[
            'flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors',
            editorStore.selectedHoseId === hose.id
              ? 'bg-brand-subtle font-medium text-brand'
              : 'text-cirku-muted hover:bg-cirku-subtle',
          ]"
          @click="editorStore.selectHose(hose.id)"
        >
          <span class="min-w-0 truncate">{{ endName(hose.from) }}</span>
          <ArrowRight class="size-3 shrink-0" aria-label="to" />
          <span class="min-w-0 flex-1 truncate">{{ endName(hose.to) }}</span>
          <span class="shrink-0 font-mono text-[10.5px]">{{ hoseReading(hose) }}</span>
          <button
            v-if="!simStore.isEditingLocked"
            type="button"
            :aria-label="`Delete the hose from ${endName(hose.from)} to ${endName(hose.to)}`"
            class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted hover:bg-red-50 hover:text-status-error"
            @click.stop="projectStore.run('remove_hose', { id: hose.id })"
          >
            <Trash2 class="size-3" />
          </button>
        </div>
      </li>
    </ul>

    <!-- Selected tank, pot or tap -->
    <div
      v-if="selected"
      :key="selected.id"
      ref="details"
      class="space-y-2.5 rounded-md border border-cirku-border bg-cirku-subtle/50 p-2.5"
    >
      <!-- Running: act on it by hand; Stop puts the start values back. -->
      <template v-if="selectedLive">
        <template v-if="selected.kind === 'tank'">
          <dl class="grid grid-cols-3 gap-1 text-center">
            <div class="rounded border border-cirku-border bg-cirku-panel px-1 py-1">
              <dt class="text-[10px] text-cirku-muted">Water</dt>
              <dd class="font-mono text-[11px] text-cirku-text">
                {{ formatLitres(selectedLive.litres) }} L
              </dd>
            </div>
            <div class="rounded border border-cirku-border bg-cirku-panel px-1 py-1">
              <dt class="text-[10px] text-cirku-muted">Cloudiness</dt>
              <dd class="font-mono text-[11px] text-cirku-text">
                {{ Math.round(selectedLive.ntu) }} NTU
              </dd>
            </div>
            <div class="rounded border border-cirku-border bg-cirku-panel px-1 py-1">
              <dt class="text-[10px] text-cirku-muted">Salt</dt>
              <dd class="font-mono text-[11px] text-cirku-text">
                {{ Math.round(selectedLive.saltPpt * 10) / 10 }} ppt
              </dd>
            </div>
          </dl>
          <div class="grid grid-cols-2 gap-1">
            <button
              type="button"
              :title="`Pours in ${formatLitres(addWaterL(selected))} L of clean water`"
              :class="liveButtonClass"
              @click="
                void simStore.waterAction(selected.id, { kind: 'add', litres: addWaterL(selected) })
              "
            >
              <Droplets class="size-3.5" /> Add water
            </button>
            <button
              type="button"
              title="Takes all the water out"
              :class="liveButtonClass"
              @click="void simStore.waterAction(selected.id, { kind: 'empty' })"
            >
              <Container class="size-3.5" /> Empty
            </button>
            <button
              type="button"
              :title="`Makes the water ${ADD_DIRT_NTU} NTU cloudier`"
              :class="liveButtonClass"
              @click="void simStore.waterAction(selected.id, { kind: 'dirt', ntu: ADD_DIRT_NTU })"
            >
              <Waves class="size-3.5" /> Add dirt
            </button>
            <button
              type="button"
              :title="`Adds ${ADD_SALT_PPT} ppt of salt`"
              :class="liveButtonClass"
              @click="void simStore.waterAction(selected.id, { kind: 'salt', ppt: ADD_SALT_PPT })"
            >
              <FlaskConical class="size-3.5" /> Add salt
            </button>
          </div>
        </template>

        <button
          v-else-if="selected.kind === 'pot'"
          type="button"
          :title="`Pours in ${formatLitres(addWaterL(selected))} L of water`"
          :class="[liveButtonClass, 'w-full']"
          @click="
            void simStore.waterAction(selected.id, { kind: 'add', litres: addWaterL(selected) })
          "
        >
          <Droplets class="size-3.5" /> Add water
        </button>

        <div v-else class="flex items-center justify-between gap-2">
          <span class="text-[11px] text-cirku-muted">Tap open</span>
          <Switch
            :model-value="selectedLive.open"
            aria-label="Tap open"
            @update:model-value="
              void simStore.waterAction(selected.id, { kind: 'tap', open: Boolean($event) })
            "
          />
        </div>
      </template>

      <template v-else>
        <input
          type="text"
          maxlength="100"
          :value="selected.name"
          aria-label="Name"
          class="h-6.5 w-full rounded border border-cirku-border bg-cirku-panel px-2 text-xs font-medium text-cirku-text focus:border-brand focus:outline-none"
          @blur="commitName(selected, $event.target as HTMLInputElement)"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />

        <div
          v-if="selected.kind === 'tank'"
          class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted"
        >
          <span>Shape</span>
          <div class="grid w-32 grid-cols-2 gap-1">
            <button
              v-for="shape in ['box', 'round'] as const"
              :key="shape"
              type="button"
              :aria-pressed="selected.shape === shape"
              :class="optionClass(selected.shape === shape)"
              @click="update(selected.id, { shape })"
            >
              {{ shape === 'box' ? 'Box' : 'Round' }}
            </button>
          </div>
        </div>

        <div
          v-if="sizeFields.length > 0"
          class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted"
        >
          <span>Size</span>
          <div class="flex items-center gap-1">
            <template v-for="(field, index) in sizeFields" :key="field.key">
              <span v-if="index > 0">×</span>
              <input
                type="number"
                min="3"
                :max="selected.kind === 'pot' ? 300 : 500"
                step="1"
                :value="shown(field.value, 100)"
                :aria-label="field.label"
                class="h-6.5 w-11 rounded border border-cirku-border bg-cirku-panel px-1 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none"
                @change="
                  commitNumber(
                    selected,
                    field.key,
                    $event.target as HTMLInputElement,
                    100,
                    3,
                    selected.kind === 'pot' ? 300 : 500,
                  )
                "
              />
            </template>
            <span>cm</span>
          </div>
        </div>

        <template v-if="selected.kind === 'tank'">
          <label class="block space-y-1">
            <span class="flex items-center justify-between text-[11px] text-cirku-muted">
              <span>Water at start</span>
              <span class="font-mono text-[10.5px] text-cirku-text">{{ fillText(selected) }}</span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              :value="fillPct(selected)"
              :aria-valuetext="fillText(selected)"
              class="h-1.5 w-full cursor-pointer accent-brand"
              @input="onSlide(selected, 'litres', $event)"
              @change="
                commitSlide(
                  selected,
                  'litres',
                  (v) => (v / 100) * tankCapacityL(selected as WaterTank),
                )
              "
            />
          </label>

          <label class="block space-y-1">
            <span class="flex items-center justify-between text-[11px] text-cirku-muted">
              <span>Cloudiness</span>
              <span class="font-mono text-[10.5px] text-cirku-text">
                {{ slide(selected, 'ntu', selected.ntu ?? 0) }} NTU
              </span>
            </span>
            <input
              type="range"
              min="0"
              max="3000"
              step="10"
              :value="slide(selected, 'ntu', selected.ntu ?? 0)"
              class="h-1.5 w-full cursor-pointer accent-brand"
              @input="onSlide(selected, 'ntu', $event)"
              @change="commitSlide(selected, 'ntu')"
            />
          </label>

          <label class="block space-y-1">
            <span class="flex items-center justify-between text-[11px] text-cirku-muted">
              <span>Salt (sea = 35)</span>
              <span class="font-mono text-[10.5px] text-cirku-text">
                {{ slide(selected, 'saltPpt', selected.saltPpt ?? 0) }} ppt
              </span>
            </span>
            <input
              type="range"
              min="0"
              max="40"
              step="0.5"
              :value="slide(selected, 'saltPpt', selected.saltPpt ?? 0)"
              class="h-1.5 w-full cursor-pointer accent-brand"
              @input="onSlide(selected, 'saltPpt', $event)"
              @change="commitSlide(selected, 'saltPpt')"
            />
          </label>
        </template>

        <template v-else-if="selected.kind === 'pot'">
          <label class="block space-y-1">
            <span class="flex items-center justify-between text-[11px] text-cirku-muted">
              <span>Soil moisture at start</span>
              <span class="font-mono text-[10.5px] text-cirku-text">
                {{ slide(selected, 'soilMoisturePct', Math.round(selected.soilMoisturePct)) }} %
              </span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              :value="slide(selected, 'soilMoisturePct', selected.soilMoisturePct)"
              class="h-1.5 w-full cursor-pointer accent-brand"
              @input="onSlide(selected, 'soilMoisturePct', $event)"
              @change="commitSlide(selected, 'soilMoisturePct')"
            />
          </label>
          <div class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
            <span>Soil dries</span>
            <div class="grid w-36 grid-cols-3 gap-1">
              <button
                v-for="opt in DRYING"
                :key="opt.value"
                type="button"
                :aria-pressed="(selected.drying ?? 'off') === opt.value"
                :class="optionClass((selected.drying ?? 'off') === opt.value)"
                @click="update(selected.id, { drying: opt.value })"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>
        </template>

        <template v-else>
          <label class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
            <span>Flow</span>
            <span class="flex items-center gap-1">
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                :value="shown(selected.flowLpm, 1)"
                class="h-6.5 w-14 rounded border border-cirku-border bg-cirku-panel px-1 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none"
                @change="
                  commitNumber(selected, 'flowLpm', $event.target as HTMLInputElement, 1, 0, 100)
                "
              />
              L/min
            </span>
          </label>
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] text-cirku-muted">Open at start</span>
            <Switch
              :model-value="selected.open !== false"
              aria-label="Open at start"
              @update:model-value="update(selected.id, { open: Boolean($event) })"
            />
          </div>
        </template>
      </template>

      <!-- The leak can be set before a run and during it -->
      <template v-if="selected.kind === 'tank'">
        <div class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
          <span>Leak</span>
          <div class="grid w-36 grid-cols-3 gap-1">
            <button
              v-for="opt in LEAKS"
              :key="opt.value"
              type="button"
              :aria-pressed="(selectedLive?.leak ?? selected.leak ?? 'off') === opt.value"
              :class="optionClass((selectedLive?.leak ?? selected.leak ?? 'off') === opt.value)"
              @click="setLeak(selected, opt.value)"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>
        <template v-if="!selectedLive">
          <label
            v-if="(selected.leak ?? 'off') !== 'off'"
            class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted"
          >
            <span>Leak height</span>
            <span class="flex items-center gap-1">
              <input
                type="number"
                min="0"
                :max="shown(selected.heightM, 100)"
                step="0.5"
                :value="shown(selected.leakHeightM ?? 0.01, 100)"
                class="h-6.5 w-14 rounded border border-cirku-border bg-cirku-panel px-1 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none"
                @change="
                  commitNumber(
                    selected,
                    'leakHeightM',
                    $event.target as HTMLInputElement,
                    100,
                    0,
                    shown(selected.heightM, 100),
                  )
                "
              />
              cm
            </span>
          </label>
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] text-cirku-muted">Lid (keeps rain out)</span>
            <Switch
              :model-value="selected.lid === true"
              aria-label="Lid"
              @update:model-value="update(selected.id, { lid: Boolean($event) })"
            />
          </div>
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] text-cirku-muted">Sensor holder on the rim</span>
            <Switch
              :model-value="selected.sensorHolder !== false"
              aria-label="Sensor holder on the rim"
              @update:model-value="update(selected.id, { sensorHolder: Boolean($event) })"
            />
          </div>
        </template>
      </template>

      <button
        v-if="selected.kind !== 'pot' && !simStore.isEditingLocked"
        type="button"
        :aria-pressed="drawingFromSelected"
        :class="[
          'inline-flex h-7 w-full items-center justify-center rounded-md border text-xs font-medium transition-colors',
          drawingFromSelected
            ? 'border-brand bg-brand text-white'
            : 'border-cirku-border bg-cirku-panel text-cirku-text hover:bg-cirku-subtle',
        ]"
        @click="toggleDrawHose(selected)"
      >
        {{ drawingFromSelected ? 'Cancel hose' : 'Draw hose' }}
      </button>
    </div>

    <!-- Rain: also while running -->
    <div class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs text-cirku-text">Rain</span>
        <div class="grid grid-cols-4 gap-1">
          <button
            v-for="opt in RAIN_OPTIONS"
            :key="opt.value"
            type="button"
            :aria-pressed="rain === opt.value"
            :class="optionClass(rain === opt.value)"
            @click="projectStore.run('set_rain', { rain: opt.value })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <label
        v-if="rain !== 'off'"
        class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted"
      >
        <span>1 hour of rain lasts</span>
        <select
          :value="rainHourSec"
          class="h-7 w-24 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
          @change="
            projectStore.run('set_rain', {
              rainHourSec: Number(($event.target as HTMLSelectElement).value),
            })
          "
        >
          <option v-for="opt in rainHourOptions" :key="opt.value" :value="opt.value">
            {{ opt.label }}
          </option>
        </select>
      </label>
    </div>
  </section>
</template>
