<script setup lang="ts">
import { computed } from 'vue'
import { MousePointer2, Move, RotateCw, Trash2, Undo2 } from '@lucide/vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const editorStore = useEditorStore()
const projectStore = useProjectStore()

const hasSelection = computed(() => editorStore.selectedPartId !== null)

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
    <!-- Select (active) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <button
          type="button"
          aria-label="Select"
          :aria-pressed="editorStore.activeTool === 'select'"
          class="inline-flex size-8 items-center justify-center rounded-lg bg-brand-subtle text-brand transition-colors"
          @click="editorStore.activeTool = 'select'"
        >
          <MousePointer2 class="size-4" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">Select</TooltipContent>
    </Tooltip>

    <!-- Move (arrives in 1.4) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            disabled
            aria-label="Move"
            class="inline-flex size-8 cursor-not-allowed items-center justify-center rounded-lg text-cirku-muted opacity-45"
          >
            <Move class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">Move (arrives in step 1.4)</TooltipContent>
    </Tooltip>

    <!-- Rotate (arrives in 1.4) -->
    <Tooltip>
      <TooltipTrigger as-child>
        <span class="inline-flex">
          <button
            type="button"
            disabled
            aria-label="Rotate"
            class="inline-flex size-8 cursor-not-allowed items-center justify-center rounded-lg text-cirku-muted opacity-45"
          >
            <RotateCw class="size-4" />
          </button>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top">Rotate (arrives in step 1.4)</TooltipContent>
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
