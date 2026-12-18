<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Copy,
  StretchHorizontal,
  Trash2,
} from '@lucide/vue'
import type { PartInstance } from '@cirku/project-format'
import { Separator } from '@/components/ui/separator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  alignSelection,
  deleteSelection,
  distributeSelection,
  duplicateSelection,
  moveSelectionCentreTo,
} from '@/services/selectionCommands'
import { selectionCentre, type AlignMode } from '@/services/selectionLayout'
import { formatCm, parseCmInput } from '@/services/units'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const props = defineProps<{
  parts: readonly PartInstance[]
}>()

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const locked = computed(() => simStore.isEditingLocked)
const centre = computed<[number, number, number]>(() => selectionCentre(props.parts) ?? [0, 0, 0])
const canDistribute = computed(() => props.parts.length >= 3)

const AXES = ['x', 'y', 'z'] as const
const posDraft = ref<[string, string, string]>(['0.00', '0.00', '0.00'])

watch(
  centre,
  (c) => {
    posDraft.value = [formatCm(c[0]), formatCm(c[1]), formatCm(c[2])]
  },
  { immediate: true },
)

function commitPosition(axis: 0 | 1 | 2) {
  if (locked.value) return
  const metres = parseCmInput(posDraft.value[axis])
  if (metres === null) {
    posDraft.value[axis] = formatCm(centre.value[axis])
    return
  }
  moveSelectionCentreTo(projectStore, editorStore, { [AXES[axis]]: metres })
}

function revertPosition(axis: 0 | 1 | 2, event: KeyboardEvent) {
  posDraft.value[axis] = formatCm(centre.value[axis])
  ;(event.target as HTMLInputElement | null)?.blur()
}

const alignButtons: { mode: AlignMode; label: string; icon: typeof Copy }[] = [
  { mode: 'left', label: 'Align left', icon: AlignHorizontalJustifyStart },
  { mode: 'centre', label: 'Align centre', icon: AlignHorizontalJustifyCenter },
  { mode: 'right', label: 'Align right', icon: AlignHorizontalJustifyEnd },
  { mode: 'front', label: 'Align front', icon: AlignVerticalJustifyEnd },
  { mode: 'back', label: 'Align back', icon: AlignVerticalJustifyStart },
]

const iconButtonClass =
  'inline-flex size-8 items-center justify-center rounded-md border border-cirku-border bg-cirku-panel text-cirku-text transition-colors hover:bg-cirku-subtle focus:outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-45'
</script>

<template>
  <div class="space-y-4 p-3.5" data-testid="multi-select-inspector">
    <section class="space-y-2">
      <h3 class="text-sm font-semibold text-cirku-text">{{ parts.length }} parts selected</h3>
      <ul class="max-h-48 space-y-0.5 overflow-y-auto" aria-label="Selected parts">
        <li v-for="part in parts" :key="part.id">
          <button
            type="button"
            :class="[
              'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-cirku-subtle',
              part.id === editorStore.activePartId ? 'font-medium text-brand' : 'text-cirku-text',
            ]"
            :title="`Select only ${part.name}`"
            @click="editorStore.selectPart(part.id)"
          >
            <span class="min-w-0 flex-1 truncate">{{ part.name }}</span>
          </button>
        </li>
      </ul>
    </section>

    <Separator class="bg-cirku-border" />

    <section class="space-y-2">
      <h3 class="text-[10px] font-semibold tracking-wider text-cirku-muted uppercase">
        Group position (cm)
      </h3>
      <div class="grid grid-cols-3 gap-2">
        <label v-for="(axisName, i) in ['X', 'Y', 'Z']" :key="axisName" class="space-y-1">
          <span class="text-[10px] font-medium text-cirku-muted">{{ axisName }}</span>
          <input
            v-model="posDraft[i as 0 | 1 | 2]"
            type="text"
            inputmode="decimal"
            :disabled="locked"
            :aria-label="`Group position ${axisName} (cm)`"
            class="h-8 w-full rounded-md border border-cirku-border bg-cirku-panel px-2 font-mono text-xs text-cirku-text focus:border-brand focus:ring-2 focus:ring-brand/20 focus:outline-none disabled:opacity-45"
            @blur="commitPosition(i as 0 | 1 | 2)"
            @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
            @keydown.esc.prevent="revertPosition(i as 0 | 1 | 2, $event)"
          />
        </label>
      </div>
    </section>

    <Separator class="bg-cirku-border" />

    <section class="space-y-2">
      <h3 class="text-[10px] font-semibold tracking-wider text-cirku-muted uppercase">Arrange</h3>
      <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Align">
        <Tooltip v-for="item in alignButtons" :key="item.mode">
          <TooltipTrigger as-child>
            <span class="inline-flex">
              <button
                type="button"
                :aria-label="item.label"
                :disabled="locked"
                :class="iconButtonClass"
                @click="alignSelection(projectStore, editorStore, item.mode)"
              >
                <component :is="item.icon" class="size-4" aria-hidden="true" />
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">
            {{ locked ? 'Stop the simulation to edit' : item.label }}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger as-child>
            <span class="inline-flex">
              <button
                type="button"
                aria-label="Distribute evenly"
                :disabled="locked || !canDistribute"
                :class="iconButtonClass"
                @click="distributeSelection(projectStore, editorStore)"
              >
                <StretchHorizontal class="size-4" aria-hidden="true" />
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">
            {{
              locked
                ? 'Stop the simulation to edit'
                : canDistribute
                  ? 'Distribute evenly'
                  : 'Distribute needs 3 or more parts'
            }}
          </TooltipContent>
        </Tooltip>
      </div>
    </section>

    <Separator class="bg-cirku-border" />

    <div class="grid grid-cols-2 gap-2 pt-0.5">
      <button
        type="button"
        :disabled="locked"
        :title="locked ? 'Stop the simulation to edit' : 'Duplicate parts (Ctrl+D)'"
        class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle focus:outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-45"
        @click="duplicateSelection(projectStore, editorStore)"
      >
        <Copy class="size-3.5 text-cirku-muted" aria-hidden="true" />
        <span>Duplicate</span>
      </button>

      <button
        type="button"
        :disabled="locked"
        :title="locked ? 'Stop the simulation to edit' : 'Delete parts (Delete)'"
        class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50/70 px-2.5 text-xs font-medium text-status-error transition-colors hover:border-red-300 hover:bg-red-100/80 focus:outline-none focus-visible:border-status-error focus-visible:ring-2 focus-visible:ring-status-error/20 disabled:cursor-not-allowed disabled:opacity-45"
        @click="deleteSelection(projectStore, editorStore)"
      >
        <Trash2 class="size-3.5" aria-hidden="true" />
        <span>Delete</span>
      </button>
    </div>
  </div>
</template>
