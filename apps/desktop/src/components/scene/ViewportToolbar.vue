<script setup lang="ts">
import { computed } from 'vue'
import { MousePointer2, Move, RotateCw, Trash2, Undo2 } from '@lucide/vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import type { ViewportTool } from '@/types/layout'

const editorStore = useEditorStore()
const projectStore = useProjectStore()

const hasSelection = computed(() => editorStore.selectedPartId !== null)

function toolButtonClass(tool: ViewportTool): string {
  return editorStore.activeTool === tool
    ? 'inline-flex size-8 items-center justify-center rounded-lg bg-brand-subtle text-brand transition-colors'
    : 'inline-flex size-8 items-center justify-center rounded-lg text-cirku-text transition-colors hover:bg-cirku-subtle'
}

function deleteSelected() {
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
    class="pointer-events-auto flex items-center gap-0.5 rounded-xl border border-cirku-border bg-cirku-panel/95 p-1 shadow-sm backdrop-blur-xs select-none"
  >
    <!-- Select (V) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <button
          type="button"
          aria-label="Select"
          :aria-pressed="editorStore.activeTool === 'select'"
          :class="toolButtonClass('select')"
          @click="editorStore.setActiveTool('select')"
        >
          <MousePointer2 class="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">Select (V)</TooltipContent>
    </Tooltip>

    <!-- Move (G) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <button
          type="button"
          aria-label="Move"
          :aria-pressed="editorStore.activeTool === 'move'"
          :class="toolButtonClass('move')"
          @click="editorStore.setActiveTool('move')"
        >
          <Move class="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">Move (G)</TooltipContent>
    </Tooltip>

    <!-- Rotate (R) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <button
          type="button"
          aria-label="Rotate"
          :aria-pressed="editorStore.activeTool === 'rotate'"
          :class="toolButtonClass('rotate')"
          @click="editorStore.setActiveTool('rotate')"
        >
          <RotateCw class="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">Rotate (R)</TooltipContent>
    </Tooltip>

    <span class="mx-1 h-4 w-px bg-cirku-border" aria-hidden="true" />

    <!-- Delete -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Delete selected part"
            :disabled="!hasSelection"
            class="inline-flex size-8 items-center justify-center rounded-lg text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:text-cirku-muted disabled:opacity-45"
            @click="deleteSelected"
          >
            <Trash2 class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">Delete selected (Del)</TooltipContent>
    </Tooltip>

    <!-- Undo -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            aria-label="Undo"
            :disabled="!projectStore.canUndo"
            class="inline-flex size-8 items-center justify-center rounded-lg text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:text-cirku-muted disabled:opacity-45"
            @click="projectStore.undo()"
          >
            <Undo2 class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">Undo (Ctrl+Z)</TooltipContent>
    </Tooltip>
  </div>
</template>
