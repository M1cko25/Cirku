<script setup lang="ts">
import { computed } from 'vue'
import { Hand, MousePointer2, Move, RotateCw, Spline, Trash2, Undo2 } from '@lucide/vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { deleteSelection } from '@/services/selectionCommands'
import type { ViewportTool } from '@/types/layout'

const props = withDefaults(
  defineProps<{
    locked?: boolean
  }>(),
  {
    locked: false,
  },
)

const editorStore = useEditorStore()
const projectStore = useProjectStore()

const hasSelection = computed(
  () => editorStore.selectedPartIds.length > 0 || editorStore.selectedWireId !== null,
)

/** Hand and Select only look and pick, so they stay usable while the simulation runs. */
function isToolLocked(tool: ViewportTool): boolean {
  return props.locked && tool !== 'hand' && tool !== 'select'
}

function toolTooltip(tool: ViewportTool, label: string): string {
  return isToolLocked(tool) ? 'Stop the simulation to edit' : label
}

function toolButtonClass(tool: ViewportTool): string {
  if (isToolLocked(tool)) {
    return 'inline-flex size-8 cursor-not-allowed items-center justify-center rounded-lg text-cirku-muted opacity-45'
  }
  return editorStore.activeTool === tool
    ? 'inline-flex size-8 items-center justify-center rounded-lg bg-brand-subtle text-brand transition-colors'
    : 'inline-flex size-8 items-center justify-center rounded-lg text-cirku-text transition-colors hover:bg-cirku-subtle'
}

function selectTool(tool: ViewportTool) {
  if (isToolLocked(tool)) return
  editorStore.setActiveTool(tool)
}

function deleteSelected() {
  if (props.locked) return
  if (editorStore.selectedWireId) {
    const id = editorStore.selectedWireId
    projectStore.run('remove_wire', { id })
    editorStore.selectWire(null)
    return
  }
  deleteSelection(projectStore, editorStore)
}
</script>

<template>
  <div
    role="toolbar"
    aria-label="Viewport tools"
    :class="[
      'pointer-events-auto flex items-center gap-0.5 rounded-xl border border-cirku-border bg-cirku-panel/95 p-1 shadow-sm backdrop-blur-xs select-none',
      locked ? 'opacity-80' : '',
    ]"
  >
    <!-- Hand (H) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Hand"
            :aria-pressed="editorStore.activeTool === 'hand'"
            :class="toolButtonClass('hand')"
            @click="selectTool('hand')"
          >
            <Hand class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top"> Hand (H) </TooltipContent>
    </Tooltip>

    <!-- Select (V) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Select"
            :disabled="isToolLocked('select')"
            :aria-pressed="!isToolLocked('select') && editorStore.activeTool === 'select'"
            :class="toolButtonClass('select')"
            @click="selectTool('select')"
          >
            <MousePointer2 class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ toolTooltip('select', 'Select (V)') }}
      </TooltipContent>
    </Tooltip>

    <!-- Move (G) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Move"
            :disabled="isToolLocked('move')"
            :aria-pressed="!isToolLocked('move') && editorStore.activeTool === 'move'"
            :class="toolButtonClass('move')"
            @click="selectTool('move')"
          >
            <Move class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ toolTooltip('move', 'Move (G)') }}
      </TooltipContent>
    </Tooltip>

    <!-- Rotate (R) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Rotate"
            :disabled="isToolLocked('rotate')"
            :aria-pressed="!isToolLocked('rotate') && editorStore.activeTool === 'rotate'"
            :class="toolButtonClass('rotate')"
            @click="selectTool('rotate')"
          >
            <RotateCw class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ toolTooltip('rotate', 'Rotate (R)') }}
      </TooltipContent>
    </Tooltip>

    <!-- Wire (W) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Wire"
            data-tour="wire"
            :disabled="isToolLocked('wire')"
            :aria-pressed="!isToolLocked('wire') && editorStore.activeTool === 'wire'"
            :class="toolButtonClass('wire')"
            @click="selectTool('wire')"
          >
            <Spline class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ toolTooltip('wire', 'Wire (W)') }}
      </TooltipContent>
    </Tooltip>

    <span class="mx-1 h-4 w-px bg-cirku-border" aria-hidden="true" />

    <!-- Delete -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Delete selected"
            :disabled="locked || !hasSelection"
            class="inline-flex size-8 items-center justify-center rounded-lg text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:text-cirku-muted disabled:opacity-45"
            @click="deleteSelected"
          >
            <Trash2 class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ locked ? 'Stop the simulation to edit' : 'Delete selected (Del)' }}
      </TooltipContent>
    </Tooltip>

    <!-- Undo -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Undo"
            :disabled="locked || !projectStore.canUndo"
            class="inline-flex size-8 items-center justify-center rounded-lg text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:text-cirku-muted disabled:opacity-45"
            @click="projectStore.undo()"
          >
            <Undo2 class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ locked ? 'Stop the simulation to edit' : 'Undo (Ctrl+Z)' }}
      </TooltipContent>
    </Tooltip>
  </div>
</template>
