<script setup lang="ts">
import { computed } from 'vue'
import { cameraInfoLine } from '@/services/cameraPanel'
import { useCameraStore } from '@/stores/camera'

/** The lines under a camera picture (section C): resolution, fps and source; the Low graphics note. */
const props = defineProps<{ cameraId: string }>()
const cameraStore = useCameraStore()

const cam = computed(() => cameraStore.cameras.find((c) => c.id === props.cameraId) ?? null)
const line = computed(() =>
  cam.value
    ? cameraInfoLine(
        cameraStore.frames[props.cameraId] ?? null,
        cameraStore.fps[props.cameraId] ?? null,
        cam.value.source,
        cameraStore.fileNameOf(props.cameraId),
      )
    : '',
)
</script>

<template>
  <div class="min-w-0 text-[11px] text-cirku-muted">
    <p class="truncate" data-testid="camera-info">{{ line }}</p>
    <p v-if="cameraStore.levelNote" class="text-status-warn" data-testid="camera-low-note">
      {{ cameraStore.levelNote }}
    </p>
    <p
      v-if="cameraStore.fallback[cameraId]"
      class="text-status-warn"
      role="status"
      data-testid="camera-fallback"
    >
      {{ cameraStore.fallback[cameraId] }}
    </p>
  </div>
</template>
