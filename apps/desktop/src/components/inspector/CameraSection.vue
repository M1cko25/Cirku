<script setup lang="ts">
import { computed, ref } from 'vue'
import { FolderOpen } from '@lucide/vue'
import type { PartInstance } from '@cirku/project-format'
import { useCameraStore } from '@/stores/camera'
import { useEditorStore } from '@/stores/editor'

/**
 * Camera block of the inspector (Phase 9 UI v1, section C): where the picture comes from, the file
 * to use for "Image or video file", and what happened if the webcam was refused. The picture source
 * itself is the "Picture source" property above; resolution and field of view are properties too.
 */
const props = defineProps<{ part: PartInstance }>()
const cameraStore = useCameraStore()
const editorStore = useEditorStore()
const fileInput = ref<HTMLInputElement | null>(null)

const cam = computed(() => cameraStore.cameras.find((c) => c.id === props.part.id) ?? null)

function onFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (file) cameraStore.chooseFile(props.part.id, file)
  input.value = ''
}

function showPanel() {
  cameraStore.pick(props.part.id)
  editorStore.openBottomTab('camera')
}
</script>

<template>
  <section v-if="cam" class="space-y-2" aria-label="Camera" data-testid="camera-section">
    <h3 class="text-[10px] font-semibold tracking-wider text-cirku-muted uppercase">Camera</h3>

    <p class="text-xs text-cirku-text" data-testid="camera-section-source">
      <span class="text-cirku-muted">Picture:</span> {{ cameraStore.sourceLabel(cam) }}
    </p>

    <div v-if="cam.source === 'file'" class="space-y-1">
      <button
        type="button"
        class="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-cirku-border bg-cirku-panel text-[11px] font-medium text-cirku-text hover:bg-cirku-subtle"
        data-testid="camera-section-choose-file"
        @click="fileInput?.click()"
      >
        <FolderOpen class="size-3 text-cirku-muted" />
        <span>{{ cameraStore.fileNameOf(cam.id) ?? 'Choose an image or video file…' }}</span>
      </button>
      <input
        ref="fileInput"
        type="file"
        accept="image/*,video/*"
        class="hidden"
        data-testid="camera-section-file-input"
        @change="onFile"
      />
      <p class="text-[11px] text-cirku-muted">
        A video loops. The file is not saved in the project.
      </p>
    </div>

    <p
      v-if="cam.source !== 'scene'"
      class="text-[11px] text-status-warn"
      data-testid="camera-section-live-note"
    >
      This picture is live: runs with it are not repeatable, and test reports say so.
    </p>
    <p
      v-if="cameraStore.fallback[cam.id]"
      class="text-[11px] text-status-warn"
      role="status"
      data-testid="camera-section-fallback"
    >
      {{ cameraStore.fallback[cam.id] }}
    </p>
    <p v-if="cam.source === 'scene'" class="text-[11px] text-cirku-muted">
      The view cone shows what the lens covers while this camera is selected.
    </p>

    <button
      type="button"
      class="text-[11px] font-medium text-brand hover:underline"
      data-testid="camera-section-open-panel"
      @click="showPanel"
    >
      Show in the Camera tab
    </button>
  </section>
</template>
