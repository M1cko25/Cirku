<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { X } from '@lucide/vue'
import type { PartInstance } from '@cirku/project-format'
import {
  knobRatio,
  knobTargets,
  knobText,
  knobValue,
  knobValueAt,
} from '@/services/partControlsView'
import { getEffectiveManifestCatalog } from '@/services/partsCatalog'
import { useSimulationStore } from '@/stores/simulation'

/**
 * Small slider beside a screw or potentiometer that was clicked in 3D. While stopped it saves once,
 * when it is let go (one undo step); while running every movement goes to the simulation.
 */
const props = defineProps<{ part: PartInstance; knobId: string }>()
const emit = defineEmits<{
  close: []
  /** Turn the model along while the change is not saved yet; `null` when it is. */
  preview: [value: number | null]
}>()

const simStore = useSimulationStore()
const rootRef = ref<HTMLElement | null>(null)
const inputRef = ref<HTMLInputElement | null>(null)
const draft = ref<number | null>(null)

const target = computed(() =>
  knobTargets(props.part.partId, getEffectiveManifestCatalog().get(props.part.partId)).find(
    (t) => t.id === props.knobId,
  ),
)
const value = computed(() => {
  if (!target.value) return 0
  return (
    draft.value ??
    knobValue(target.value, props.part, {
      trimmer: simStore.getTrimmerValue,
      controls: simStore.getControlValues,
    })
  )
})

async function send(next: number) {
  const t = target.value
  if (!t) return
  if (t.kind === 'trimmer') await simStore.setTrimmer(props.part.id, t.id, next)
  else await simStore.setControl(props.part.id, t.id, next)
}

function onInput(event: Event) {
  const t = target.value
  if (!t) return
  const next = knobValueAt(t, Number((event.target as HTMLInputElement).value) / 1000)
  if (simStore.isLive) return void send(next)
  draft.value = next
  emit('preview', next)
}

function onChange(event: Event) {
  const t = target.value
  if (!t) return
  const at = knobValueAt(t, Number((event.target as HTMLInputElement).value) / 1000)
  const springs = t.kind === 'slider' && t.control.springBack && simStore.isLive
  void send(springs && t.kind === 'slider' ? t.control.start : at)
  draft.value = null
  emit('preview', null)
}

function onWindowPointerDown(event: PointerEvent) {
  if (!rootRef.value?.contains(event.target as Node)) emit('close')
}
function onKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  event.stopPropagation()
  emit('close')
}

onMounted(() => {
  window.addEventListener('pointerdown', onWindowPointerDown, { capture: true })
  inputRef.value?.focus()
})
onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', onWindowPointerDown, { capture: true })
  emit('preview', null)
})
</script>

<template>
  <div
    v-if="target"
    ref="rootRef"
    role="dialog"
    :aria-label="target.label"
    data-testid="knob-slider"
    class="absolute z-30 w-52 space-y-1.5 rounded-lg border border-cirku-border bg-cirku-panel px-3 py-2 shadow-lg"
    @keydown="onKeydown"
  >
    <div class="flex items-center gap-2 text-xs">
      <span class="min-w-0 flex-1 truncate font-medium text-cirku-text">{{ target.label }}</span>
      <span class="shrink-0 font-mono text-cirku-text">{{ knobText(target, value) }}</span>
      <button
        type="button"
        aria-label="Close"
        class="-mr-1 p-0.5 text-cirku-muted hover:text-cirku-text"
        @click="emit('close')"
      >
        <X class="size-3.5" />
      </button>
    </div>
    <input
      ref="inputRef"
      type="range"
      min="0"
      max="1000"
      :value="Math.round(knobRatio(target, value) * 1000)"
      :aria-label="target.label"
      :aria-valuetext="knobText(target, value)"
      class="h-1.5 w-full cursor-pointer accent-brand"
      @input="onInput"
      @change="onChange"
    />
  </div>
</template>
