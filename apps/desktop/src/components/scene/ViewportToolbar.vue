<script setup lang="ts">
import { computed } from 'vue'
import { MousePointer2, Move, RotateCw, Spline, Trash2, Undo2 } from '@lucide/vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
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
  () => editorStore.selectedPartId !== null || editorStore.selectedWireId !== null,
)

function toolButtonClass(tool: ViewportTool): string {
  if (props.locked) {
    return 'inline-flex size-8 cursor-not-allowed items-center justify-center rounded-lg text-cirku-muted opacity-45'
  }
  return editorStore.activeTool === tool
    ? 'inline-flex size-8 items-center justify-center rounded-lg bg-brand-subtle text-brand transition-colors'
    : 'inline-flex size-8 items-center justify-center rounded-lg text-cirku-text transition-colors hover:bg-cirku-subtle'
}

function selectTool(tool: ViewportTool) {
  if (props.locked) return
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
  if (!editorStore.selectedPartId) return
  const id = editorStore.selectedPartId
  projectStore.run('remove_part', { id })
  editorStore.selectPart(null)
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
    <!-- Select (V) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Select"
            :disabled="locked"
            :aria-pressed="!locked && editorStore.activeTool === 'select'"
            :class="toolButtonClass('select')"
            @click="selectTool('select')"
          >
            <MousePointer2 class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ locked ? 'Stop the simulation to edit' : 'Select (V)' }}
      </TooltipContent>
    </Tooltip>

    <!-- Move (G) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Move"
            :disabled="locked"
            :aria-pressed="!locked && editorStore.activeTool === 'move'"
            :class="toolButtonClass('move')"
            @click="selectTool('move')"
          >
            <Move class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ locked ? 'Stop the simulation to edit' : 'Move (G)' }}
      </TooltipContent>
    </Tooltip>

    <!-- Rotate (R) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Rotate"
            :disabled="locked"
            :aria-pressed="!locked && editorStore.activeTool === 'rotate'"
            :class="toolButtonClass('rotate')"
            @click="selectTool('rotate')"
          >
            <RotateCw class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ locked ? 'Stop the simulation to edit' : 'Rotate (R)' }}
      </TooltipContent>
    </Tooltip>

    <!-- Wire (W) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Wire"
            :disabled="locked"
            :aria-pressed="!locked && editorStore.activeTool === 'wire'"
            :class="toolButtonClass('wire')"
            @click="selectTool('wire')"
          >
            <Spline class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">
        {{ locked ? 'Stop the simulation to edit' : 'Wire (W)' }}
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
