<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { Box, ChevronDown, CloudFog, Flame, FlameKindling, Plus, Trash2 } from '@lucide/vue'
import {
  burnableModels,
  DEFAULT_BOX_M,
  DEFAULT_BURN,
  DEFAULT_FIRE_DELAY_S,
  DEFAULT_FIRE_ROOM_M,
  fireItems,
  fireWidthM,
  MAX_BURN_BOXES,
  MAX_BURNING,
  type FireItem,
  type FireKind,
  type FireStart,
  type SmokeClearing,
} from '@cirku/project-format'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import BurnSettings from '@/components/world/BurnSettings.vue'
import FireRunButtons from '@/components/world/FireRunButtons.vue'
import { FIRE_KIND_LABELS, fireReading, formatPpm, smokeLabel } from '@/services/fireView'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

/** World panel, "Fire and smoke" (Fire and Smoke Simulation v1, A and I). */

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const fire = computed(() => projectStore.project.environment.fire)
const items = computed(() => fireItems(fire.value))
const models = computed(() => {
  const { environment, scene } = projectStore.project
  return burnableModels({ environment, scene })
})
const roomM = computed(() => fire.value?.roomM ?? DEFAULT_FIRE_ROOM_M)
const clearing = computed<SmokeClearing>(() => fire.value?.clearing ?? 'normal')
const live = computed(() => (simStore.isLive ? simStore.fireState : null))

const selected = computed<FireItem | null>(
  () => items.value.find((i) => i.id === editorStore.selectedFireItemId) ?? null,
)
const start = computed<FireStart>(() => selected.value?.start ?? 'run')

// The section sits low in the panel: something picked in the 3D view must not stay out of sight.
const details = useTemplateRef<HTMLElement>('details')
watch(
  () => editorStore.selectedFireItemId,
  async (id) => {
    if (!id) return
    await nextTick()
    details.value?.scrollIntoView?.({ block: 'nearest' })
  },
  { immediate: true, flush: 'post' },
)

const ICONS: Readonly<Record<FireKind, typeof Flame>> = {
  candle: FlameKindling,
  fire: Flame,
  smoke: CloudFog,
  box: Box,
}
const KIND_ORDER = ['candle', 'fire', 'smoke', 'box'] as const
const CLEARING: readonly { value: SmokeClearing; label: string }[] = [
  { value: 'slow', label: 'Slow' },
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Fast' },
]
const STARTS = computed<{ value: FireStart; label: string }[]>(() => [
  { value: 'run', label: 'At run' },
  { value: 'delay', label: `After ${selected.value?.delaySec ?? DEFAULT_FIRE_DELAY_S} s` },
  { value: 'hand', label: 'By hand' },
])
const ROOM_FIELDS = [
  { label: 'Room width in metres', min: 1, max: 20 },
  { label: 'Room depth in metres', min: 1, max: 20 },
  { label: 'Room height in metres', min: 1, max: 10 },
] as const
const BOX_FIELDS = [
  'Width in centimetres',
  'Height in centimetres',
  'Depth in centimetres',
] as const

const optionClass = (on: boolean) => [
  'rounded-md border px-1.5 py-1 text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60',
  on
    ? 'border-brand bg-brand-subtle text-brand'
    : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
]

function isFull(kind: FireKind): boolean {
  const boxes = items.value.filter((i) => i.kind === 'box').length
  return kind === 'box' ? boxes >= MAX_BURN_BOXES : items.value.length - boxes >= MAX_BURNING
}

function addItem(kind: FireKind) {
  const id = crypto.randomUUID()
  projectStore.run('add_fire_item', { id, kind })
  editorStore.selectFireItem(id)
  focusItem(id)
}

function focusItem(id: string) {
  const item = items.value.find((i) => i.id === id)
  if (!item) return
  const [x, y, z] = item.position
  editorStore.requestCameraFocus([x, y, z], Math.max(0.9, fireWidthM(item) * 5))
}

function update(id: string, patch: Partial<FireItem>) {
  projectStore.run('update_fire_item', { id, ...patch })
}

function commitName(item: FireItem, input: HTMLInputElement) {
  const name = input.value.trim()
  if (!name) input.value = item.name
  else if (name !== item.name) update(item.id, { name })
}

/** Out of range goes to the nearest limit, nonsense goes back to `before`. */
function readNumber(input: HTMLInputElement, before: number, min: number, max: number) {
  const value = Number(input.value)
  const valid = input.value.trim() !== '' && Number.isFinite(value)
  const next = valid ? Math.min(max, Math.max(min, value)) : before
  input.value = String(next)
  return next
}

const cm = (m: number) => Math.round(m * 1000) / 10

function commitBoxSize(item: FireItem, axis: number, input: HTMLInputElement) {
  const boxM = [...(item.boxM ?? DEFAULT_BOX_M)] as [number, number, number]
  const next = readNumber(input, cm(boxM[axis]!), 2, 300) / 100
  if (next === boxM[axis]) return
  boxM[axis] = next
  update(item.id, { boxM })
}

function commitRoom(axis: number, input: HTMLInputElement) {
  const next = [...roomM.value] as [number, number, number]
  const { min, max } = ROOM_FIELDS[axis]!
  const value = readNumber(input, next[axis]!, min, max)
  if (value === next[axis]) return
  next[axis] = value
  projectStore.run('set_smoke_room', { roomM: next })
}

function commitSeconds(
  item: FireItem,
  key: 'delaySec' | 'growSec',
  before: number,
  input: HTMLInputElement,
) {
  const next = readNumber(input, before, 1, 600)
  if (next !== before) update(item.id, { [key]: next })
}

// A slider shows its value while it moves and becomes one undo step when it is let go.
const draft = ref<{ id: string; key: 'sizeM' | 'smoke'; value: number } | null>(null)
function slide(item: FireItem, key: 'sizeM' | 'smoke', stored: number): number {
  const d = draft.value
  return d && d.id === item.id && d.key === key ? d.value : stored
}
function onSlide(item: FireItem, key: 'sizeM' | 'smoke', event: Event) {
  draft.value = { id: item.id, key, value: Number((event.target as HTMLInputElement).value) / 100 }
}
function commitSlide(item: FireItem, key: 'sizeM' | 'smoke') {
  const d = draft.value
  draft.value = null
  if (d && d.id === item.id && d.key === key) update(item.id, { [key]: d.value })
}
</script>

<template>
  <section class="space-y-2.5" aria-label="Fire and smoke">
    <div class="flex items-center justify-between">
      <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
        Fire and smoke
      </h3>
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
          <DropdownMenuItem
            v-for="kind in KIND_ORDER"
            :key="kind"
            :disabled="isFull(kind)"
            @select="addItem(kind)"
          >
            <component :is="ICONS[kind]" class="size-3.5" />
            <span>{{ FIRE_KIND_LABELS[kind] }}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>

    <div
      v-if="items.length === 0 && models.length === 0"
      class="rounded-md border border-dashed border-cirku-border bg-cirku-subtle/40 px-2.5 py-3 text-center text-[11px] text-cirku-muted"
    >
      No fire yet. Add a candle, a small fire or a smoke source to test flame, smoke and temperature
      sensors.
    </div>

    <ul v-else class="space-y-0.5" role="listbox" aria-label="Fires, smoke and burnable things">
      <li v-for="item in items" :key="item.id">
        <div
          role="option"
          :aria-selected="editorStore.selectedFireItemId === item.id"
          :class="[
            'flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors',
            editorStore.selectedFireItemId === item.id
              ? 'bg-brand-subtle font-medium text-brand'
              : 'text-cirku-text hover:bg-cirku-subtle',
          ]"
          @click="editorStore.selectFireItem(item.id)"
          @dblclick="focusItem(item.id)"
        >
          <component :is="ICONS[item.kind]" class="size-3.5 shrink-0 opacity-80" />
          <span class="min-w-0 flex-1 truncate">{{ item.name }}</span>
          <span class="shrink-0 font-mono text-[10.5px] text-cirku-muted">
            {{ fireReading(live?.items[item.id], item.kind) }}
          </span>
          <button
            v-if="!simStore.isLive"
            type="button"
            :aria-label="`Delete ${item.name}`"
            class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted hover:bg-red-50 hover:text-status-error"
            @click.stop="projectStore.run('remove_fire_item', { id: item.id })"
          >
            <Trash2 class="size-3" />
          </button>
        </div>
      </li>
      <!-- Imported models with "Can burn" on: their settings are in the inspector. -->
      <li v-for="model in models" :key="model.id">
        <div
          role="option"
          :aria-selected="editorStore.selectedModelId === model.id"
          :class="[
            'flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors',
            editorStore.selectedModelId === model.id
              ? 'bg-brand-subtle font-medium text-brand'
              : 'text-cirku-text hover:bg-cirku-subtle',
          ]"
          @click="editorStore.selectModel(model.id)"
        >
          <Box class="size-3.5 shrink-0 opacity-80" />
          <span class="min-w-0 flex-1 truncate">{{ model.name }}</span>
          <span class="shrink-0 font-mono text-[10.5px] text-cirku-muted">
            {{ fireReading(live?.items[model.id]) }}
          </span>
        </div>
      </li>
    </ul>

    <!-- Selected fire, smoke source or box -->
    <div
      v-if="selected"
      :key="selected.id"
      ref="details"
      class="space-y-2.5 rounded-md border border-cirku-border bg-cirku-subtle/50 p-2.5"
    >
      <!-- Running: act on it by hand; Stop puts everything back. -->
      <template v-if="live">
        <FireRunButtons
          v-if="live.items[selected.id]"
          :item-id="selected.id"
          :kind="selected.kind"
        />
        <p v-else class="text-[11px] text-cirku-muted">This box does not burn.</p>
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

        <template v-if="selected.kind === 'box'">
          <div class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
            <span>Size</span>
            <div class="flex items-center gap-1">
              <template v-for="(label, axis) in BOX_FIELDS" :key="label">
                <span v-if="axis > 0">×</span>
                <input
                  type="number"
                  min="2"
                  max="300"
                  step="1"
                  :value="cm((selected.boxM ?? DEFAULT_BOX_M)[axis]!)"
                  :aria-label="label"
                  class="h-6.5 w-11 rounded border border-cirku-border bg-cirku-panel px-1 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none"
                  @change="commitBoxSize(selected, axis, $event.target as HTMLInputElement)"
                />
              </template>
              <span>cm</span>
            </div>
          </div>
          <BurnSettings
            :can-burn="selected.canBurn !== false"
            :burn="selected.burn ?? DEFAULT_BURN"
            @can-burn="update(selected.id, { canBurn: $event })"
            @burn="update(selected.id, { burn: $event })"
          />
        </template>

        <template v-else>
          <label v-if="selected.kind === 'fire'" class="block space-y-1">
            <span class="flex items-center justify-between text-[11px] text-cirku-muted">
              <span>Size</span>
              <span class="font-mono text-[10.5px] text-cirku-text">
                {{ Math.round(slide(selected, 'sizeM', fireWidthM(selected)) * 100) }} cm
              </span>
            </span>
            <input
              type="range"
              min="5"
              max="100"
              step="1"
              :value="Math.round(slide(selected, 'sizeM', fireWidthM(selected)) * 100)"
              class="h-1.5 w-full cursor-pointer accent-brand"
              @input="onSlide(selected, 'sizeM', $event)"
              @change="commitSlide(selected, 'sizeM')"
            />
          </label>

          <label v-if="selected.kind !== 'candle'" class="block space-y-1">
            <span class="flex items-center justify-between text-[11px] text-cirku-muted">
              <span>Smoke</span>
              <span class="font-mono text-[10.5px] text-cirku-text">
                {{ smokeLabel(slide(selected, 'smoke', selected.smoke ?? 0)) }}
              </span>
            </span>
            <input
              type="range"
              min="0"
              max="100"
              step="1"
              :value="Math.round(slide(selected, 'smoke', selected.smoke ?? 0) * 100)"
              :aria-valuetext="smokeLabel(slide(selected, 'smoke', selected.smoke ?? 0))"
              class="h-1.5 w-full cursor-pointer accent-brand"
              @input="onSlide(selected, 'smoke', $event)"
              @change="commitSlide(selected, 'smoke')"
            />
          </label>

          <div class="space-y-1.5 text-[11px] text-cirku-muted">
            <span>Starts</span>
            <div class="grid grid-cols-3 gap-1">
              <button
                v-for="opt in STARTS"
                :key="opt.value"
                type="button"
                :aria-pressed="start === opt.value"
                :class="optionClass(start === opt.value)"
                @click="update(selected.id, { start: opt.value })"
              >
                {{ opt.label }}
              </button>
            </div>
          </div>
          <label
            v-if="start === 'delay'"
            class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted"
          >
            <span>Starts after</span>
            <span class="flex items-center gap-1">
              <input
                type="number"
                min="1"
                max="600"
                step="1"
                :value="selected.delaySec ?? DEFAULT_FIRE_DELAY_S"
                class="h-6.5 w-14 rounded border border-cirku-border bg-cirku-panel px-1 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none"
                @change="
                  commitSeconds(
                    selected,
                    'delaySec',
                    selected.delaySec ?? DEFAULT_FIRE_DELAY_S,
                    $event.target as HTMLInputElement,
                  )
                "
              />
              s
            </span>
          </label>

          <template v-if="selected.kind === 'fire'">
            <div class="flex items-center justify-between gap-2">
              <span class="text-[11px] text-cirku-muted">Grows</span>
              <Switch
                :model-value="(selected.growSec ?? 0) > 0"
                aria-label="Grows"
                @update:model-value="update(selected.id, { growSec: $event ? 30 : 0 })"
              />
            </div>
            <label
              v-if="(selected.growSec ?? 0) > 0"
              class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted"
            >
              <span>Reaches full size in</span>
              <span class="flex items-center gap-1">
                <input
                  type="number"
                  min="1"
                  max="600"
                  step="1"
                  :value="selected.growSec"
                  class="h-6.5 w-14 rounded border border-cirku-border bg-cirku-panel px-1 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none"
                  @change="
                    commitSeconds(
                      selected,
                      'growSec',
                      selected.growSec!,
                      $event.target as HTMLInputElement,
                    )
                  "
                />
                s
              </span>
            </label>
          </template>
        </template>
      </template>
    </div>

    <!-- The room the smoke collects in -->
    <div v-if="items.length > 0 || models.length > 0" class="space-y-1.5">
      <div class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
        <span title="The smoke collects in this space, around the middle of the scene">Room</span>
        <div class="flex items-center gap-1">
          <template v-for="(field, axis) in ROOM_FIELDS" :key="field.label">
            <span v-if="axis > 0">×</span>
            <input
              type="number"
              :min="field.min"
              :max="field.max"
              step="0.5"
              :value="roomM[axis]"
              :disabled="simStore.isEditingLocked"
              :aria-label="field.label"
              class="h-6.5 w-11 rounded border border-cirku-border bg-cirku-panel px-1 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none disabled:opacity-60"
              @change="commitRoom(axis, $event.target as HTMLInputElement)"
            />
          </template>
          <span>m</span>
        </div>
      </div>
      <div class="flex items-center justify-between gap-2 text-[11px] text-cirku-muted">
        <span>Smoke clears</span>
        <div class="grid w-40 grid-cols-3 gap-1">
          <button
            v-for="opt in CLEARING"
            :key="opt.value"
            type="button"
            :disabled="simStore.isEditingLocked"
            :aria-pressed="clearing === opt.value"
            :class="optionClass(clearing === opt.value)"
            @click="projectStore.run('set_smoke_room', { clearing: opt.value })"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <p v-if="live" class="space-y-0.5 text-[11px] text-cirku-muted">
        <span class="block">Smoke now</span>
        <span class="block font-mono text-[10.5px] text-cirku-text">
          ceiling {{ formatPpm(live.ceilingPpm) }}, table {{ formatPpm(live.tablePpm) }}
        </span>
      </p>
    </div>
  </section>
</template>
