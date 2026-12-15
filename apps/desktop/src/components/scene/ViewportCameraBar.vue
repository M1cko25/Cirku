<script setup lang="ts">
import { Maximize2, Minimize2 } from '@lucide/vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import type { CameraPresetId } from '@/types/layout'

const editorStore = useEditorStore()
const projectStore = useProjectStore()

const presets: { id: CameraPresetId; label: string }[] = [
  { id: 'orbit', label: 'Perspective' },
  { id: 'top', label: 'Top' },
  { id: 'front', label: 'Front' },
]
</script>

<template>
  <div
    class="pointer-events-auto flex items-center gap-1 rounded-lg border border-cirku-border bg-cirku-panel/95 p-1 shadow-sm backdrop-blur-xs select-none"
  >
    <div class="flex items-center gap-0.5" role="group" aria-label="Camera presets">
      <button
        v-for="preset in presets"
        :key="preset.id"
        type="button"
        :aria-pressed="projectStore.project.scene.camera.preset === preset.id"
        :class="[
          'rounded-md px-2.5 py-1 text-xs transition-colors',
          projectStore.project.scene.camera.preset === preset.id
            ? 'bg-cirku-subtle font-semibold text-cirku-text shadow-2xs'
            : 'font-medium text-cirku-muted hover:text-cirku-text',
        ]"
        @click="editorStore.requestCameraPreset(preset.id)"
      >
        {{ preset.label }}
      </button>
    </div>

    <span class="mx-0.5 h-4 w-px bg-cirku-border" aria-hidden="true" />

    <Tooltip>
      <TooltipTrigger as-child>
        <button
          type="button"
          :aria-label="editorStore.fullscreen ? 'Exit fullscreen' : 'Fullscreen viewport'"
          :aria-pressed="editorStore.fullscreen"
          class="inline-flex size-7 items-center justify-center rounded-md text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
          @click="editorStore.toggleFullscreen()"
        >
          <Minimize2 v-if="editorStore.fullscreen" class="size-3.5" />
          <Maximize2 v-else class="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        {{ editorStore.fullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen viewport' }}
      </TooltipContent>
    </Tooltip>
  </div>
</template>
