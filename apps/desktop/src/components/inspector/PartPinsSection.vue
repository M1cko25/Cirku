<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { PartPin } from '@cirku/parts'
import type { PartInstance } from '@cirku/project-format'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore, type LivePinReading } from '@/stores/simulation'

const props = defineProps<{
  part: PartInstance
  pins: readonly PartPin[]
}>()

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const labelDrafts = ref<Record<string, string>>({})

const isLive = computed(() => simStore.isEditingLocked)
const liveReadings = computed<Record<string, LivePinReading>>(
  () => simStore.livePinReadingsByPartId[props.part.id] ?? {},
)

function syncDrafts() {
  const next: Record<string, string> = {}
  for (const pin of props.pins) {
    next[pin.id] = props.part.pinLabels[pin.id] ?? ''
  }
  labelDrafts.value = next
}

watch(
  () => [props.part.id, props.part.pinLabels, props.pins],
  () => syncDrafts(),
  { immediate: true, deep: true },
)

onBeforeUnmount(() => {
  editorStore.clearHoveredPin()
})

/** Pin dot colours per Part Inspector v1: power red, ground black, digital blue, analog green, other grey. */
function pinDotClass(pin: PartPin): string {
  switch (pin.type) {
    case 'power':
      return 'bg-red-500'
    case 'gnd':
      return 'bg-zinc-900'
    case 'digital':
      return 'bg-blue-600'
    case 'analog':
      return 'bg-emerald-600'
    default:
      return 'bg-zinc-400'
  }
}

function liveToneClass(tone: LivePinReading['tone'] | undefined): string {
  switch (tone) {
    case 'high':
      return 'text-status-run font-semibold'
    case 'pwm':
      return 'text-status-info font-semibold'
    case 'analog':
      return 'text-emerald-600 font-semibold'
    case 'conflict':
      return 'text-status-error font-semibold'
    case 'low':
      return 'text-cirku-text'
    default:
      return 'text-cirku-muted'
  }
}

function onInput(pinId: string, value: string) {
  labelDrafts.value = { ...labelDrafts.value, [pinId]: value }
}

function commitPinLabel(pinId: string) {
  if (isLive.value) return
  const trimmed = (labelDrafts.value[pinId] ?? '').trim()
  labelDrafts.value = { ...labelDrafts.value, [pinId]: trimmed }
  const current = props.part.pinLabels[pinId] ?? ''
  if (trimmed === current) return
  projectStore.run('set_pin_label', {
    id: props.part.id,
    pinId,
    label: trimmed,
  })
}

function revertPinLabel(pinId: string, event: KeyboardEvent) {
  labelDrafts.value = {
    ...labelDrafts.value,
    [pinId]: props.part.pinLabels[pinId] ?? '',
  }
  ;(event.target as HTMLInputElement | null)?.blur()
}

function onPinHoverStart(pinId: string) {
  editorStore.setHoveredPin(props.part.id, pinId)
}

function onPinHoverEnd(pinId: string) {
  if (
    editorStore.hoveredPin?.partInstanceId === props.part.id &&
    editorStore.hoveredPin.pinId === pinId
  ) {
    editorStore.clearHoveredPin()
  }
}
</script>

<template>
  <section aria-label="Pins" class="space-y-2">
    <div class="flex items-center justify-between">
      <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
        {{ isLive ? 'Pins (Live)' : 'Pins' }}
      </h3>
      <span class="font-mono text-[10px] text-cirku-muted">{{ pins.length }}</span>
    </div>

    <p v-if="pins.length === 0" class="text-xs text-cirku-muted">No electrical pins</p>

    <ul v-else class="max-h-60 space-y-1 overflow-x-hidden overflow-y-auto">
      <li
        v-for="pin in pins"
        :key="pin.id"
        class="flex items-center justify-between gap-2 rounded-md px-1.5 py-1 transition-colors hover:bg-cirku-subtle/75"
        @mouseenter="onPinHoverStart(pin.id)"
        @mouseleave="onPinHoverEnd(pin.id)"
        @focusin="onPinHoverStart(pin.id)"
        @focusout="onPinHoverEnd(pin.id)"
      >
        <span
          class="flex min-w-0 items-center gap-1.5"
          :class="isLive ? 'flex-1' : 'w-[64px] shrink-0'"
        >
          <span
            :class="['size-2 shrink-0 rounded-full', pinDotClass(pin)]"
            :title="pin.type"
            aria-hidden="true"
          />
          <span
            class="truncate font-mono text-[11px] font-medium text-cirku-text"
            :title="pin.label || pin.id"
          >
            {{ pin.label || pin.id }}
          </span>
          <span
            v-if="isLive && part.pinLabels[pin.id]"
            class="truncate text-[11px] text-cirku-muted"
          >
            · {{ part.pinLabels[pin.id] }}
          </span>
        </span>

        <span
          v-if="isLive"
          :class="['shrink-0 font-mono text-[11px]', liveToneClass(liveReadings[pin.id]?.tone)]"
        >
          {{ liveReadings[pin.id]?.label ?? 'LOW' }}
        </span>

        <input
          v-else
          type="text"
          maxlength="40"
          :value="labelDrafts[pin.id] ?? ''"
          placeholder="Your label"
          :aria-label="`Pin ${pin.label || pin.id} label`"
          class="h-6 min-w-0 flex-1 rounded border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text placeholder:text-cirku-muted/60 transition-colors outline-none focus:border-brand focus:ring-2 focus:ring-brand/15"
          @input="onInput(pin.id, ($event.target as HTMLInputElement).value)"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent="revertPinLabel(pin.id, $event)"
          @blur="commitPinLabel(pin.id)"
        />
      </li>
    </ul>
  </section>
</template>
