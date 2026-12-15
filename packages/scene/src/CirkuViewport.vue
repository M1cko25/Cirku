<script setup lang="ts">
import { TresCanvas } from '@tresjs/core'
import { SCENE_DEFAULTS } from './defaults'
import SceneRig from './SceneRig.vue'
import type { SceneCameraPose, ViewportCameraRequest, ViewportPartItem } from './camera'

withDefaults(
  defineProps<{
    camera: SceneCameraPose
    cameraRequest?: ViewportCameraRequest | null
    parts?: readonly ViewportPartItem[]
    selectedPartId?: string | null
  }>(),
  {
    cameraRequest: null,
    parts: () => [],
    selectedPartId: null,
  },
)

const emit = defineEmits<{
  cameraChange: [pose: SceneCameraPose]
  cameraMoveStart: []
  selectPart: [id: string | null]
  fps: [fps: number]
}>()
</script>

<template>
  <div
    :style="{
      position: 'relative',
      width: '100%',
      height: '100%',
      overflow: 'hidden',
      backgroundColor: SCENE_DEFAULTS.background,
    }"
    @contextmenu.prevent
  >
    <TresCanvas
      :clear-color="SCENE_DEFAULTS.background"
      shadows
      style="display: block; width: 100%; height: 100%"
    >
      <SceneRig
        :camera="camera"
        :camera-request="cameraRequest"
        :parts="parts"
        :selected-part-id="selectedPartId"
        @camera-change="emit('cameraChange', $event)"
        @camera-move-start="emit('cameraMoveStart')"
        @select-part="emit('selectPart', $event)"
        @fps="emit('fps', $event)"
      />
    </TresCanvas>
  </div>
</template>
