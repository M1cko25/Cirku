<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PartInstance } from '@cirku/project-format'
import { clampAboveFloor } from '@cirku/scene'
import { Separator } from '@/components/ui/separator'
import { getCatalogPart } from '@/services/partsCatalog'
import { formatCm, parseCmInput } from '@/services/units'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{
  part: PartInstance
}>()

const projectStore = useProjectStore()
const editorStore = useEditorStore()

const catalogEntry = computed(() => getCatalogPart(props.part.partId))

const displayedPosition = computed(() =>
  editorStore.liveTransform?.partId === props.part.id
    ? editorStore.liveTransform.transform.position
    : props.part.transform.position,
)

const nameDraft = ref(props.part.name)
const posDraft = ref<[string, string, string]>([
  formatCm(displayedPosition.value[0]),
  formatCm(displayedPosition.value[1]),
  formatCm(displayedPosition.value[2]),
])

function syncPositionFrom(pos: readonly [number, number, number]) {
  posDraft.value = [formatCm(pos[0]), formatCm(pos[1]), formatCm(pos[2])]
}

watch(
  () => props.part.name,
  (nextName) => {
    nameDraft.value = nextName
  },
)

watch(
  displayedPosition,
  (nextPos) => {
    syncPositionFrom(nextPos)
  },
  { deep: true },
)

function commitName() {
  const trimmed = nameDraft.value.trim()
  if (!trimmed) {
    nameDraft.value = props.part.name
    return
  }
  if (trimmed !== props.part.name) {
    projectStore.run('rename_part', { id: props.part.id, name: trimmed })
  }
}

function revertName(event: KeyboardEvent) {
  nameDraft.value = props.part.name
  ;(event.target as HTMLInputElement | null)?.blur()
}

function commitAxis(axis: 0 | 1 | 2) {
  const raw = posDraft.value[axis]
  const parsedMetres = parseCmInput(raw)
  if (parsedMetres === null) {
    posDraft.value[axis] = formatCm(props.part.transform.position[axis])
    return
  }
  const valueMetres = axis === 1 ? clampAboveFloor(parsedMetres) : parsedMetres
  const current = props.part.transform.position
  if (Math.abs(valueMetres - current[axis]) < 1e-6) {
    posDraft.value[axis] = formatCm(current[axis])
    return
  }
  const nextPosition: [number, number, number] = [current[0], current[1], current[2]]
  nextPosition[axis] = valueMetres
  projectStore.run('move_part', {
    id: props.part.id,
    transform: {
      ...props.part.transform,
      position: nextPosition,
    },
  })
}

function revertAxis(axis: 0 | 1 | 2, event: KeyboardEvent) {
  posDraft.value[axis] = formatCm(props.part.transform.position[axis])
  ;(event.target as HTMLInputElement | null)?.blur()
}

const axes: { index: 0 | 1 | 2; label: string }[] = [
  { index: 0, label: 'X' },
  { index: 1, label: 'Y' },
  { index: 2, label: 'Z' },
]
</script>

<template>
  <div class="space-y-4 p-3.5">
    <!-- Part header: thumbnail, editable name, part type -->
    <div class="flex items-start gap-2.5">
      <div
        class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-cirku-subtle p-1"
      >
        <img
          v-if="catalogEntry?.thumbnailUrl"
          :src="catalogEntry.thumbnailUrl"
          :alt="catalogEntry.name"
          draggable="false"
          class="max-h-full max-w-full object-contain"
        />
        <span v-else class="font-mono text-[10px] text-cirku-muted">{{ part.partId }}</span>
      </div>

      <div class="min-w-0 flex-1 space-y-0.5">
        <input
          v-model="nameDraft"
          type="text"
          maxlength="100"
          aria-label="Part name"
          class="h-7 w-full rounded-md border border-transparent bg-transparent px-1.5 -ml-1.5 text-[14px] font-semibold text-cirku-text transition-colors hover:border-cirku-border focus:border-brand focus:bg-cirku-panel focus:outline-none focus:ring-2 focus:ring-brand/15"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent="revertName"
          @blur="commitName"
        />
        <p class="truncate text-[11px] text-cirku-muted">
          {{ catalogEntry?.displayName ?? part.partId }}
        </p>
      </div>
    </div>

    <Separator class="bg-cirku-border" />

    <!-- Position X / Y / Z in cm -->
    <section class="space-y-2">
      <div class="flex items-center justify-between">
        <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
          Position
        </h3>
        <span class="font-mono text-[10px] text-cirku-muted">cm</span>
      </div>

      <div class="grid grid-cols-3 gap-1.5">
        <label
          v-for="axis in axes"
          :key="axis.label"
          class="flex items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2 py-1.5 transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15"
        >
          <span class="text-[11px] font-medium text-cirku-muted">{{ axis.label }}</span>
          <input
            v-model="posDraft[axis.index]"
            type="text"
            inputmode="decimal"
            :aria-label="`Position ${axis.label} (cm)`"
            class="w-full min-w-0 bg-transparent font-mono text-xs text-cirku-text focus:outline-none"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
            @keydown.esc.prevent="revertAxis(axis.index, $event)"
            @blur="commitAxis(axis.index)"
          />
        </label>
      </div>
    </section>
  </div>
</template>
