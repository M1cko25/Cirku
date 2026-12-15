<script setup lang="ts">
import { ref } from 'vue'
import { TresCanvas } from '@tresjs/core'
import { SCENE_DEFAULTS } from './defaults'
import SceneRig from './SceneRig.vue'
import type {
  SceneCameraPose,
  Vec3,
  ViewportCameraRequest,
  ViewportPartItem,
  ViewportPinHighlight,
  ViewportPlacingSpec,
  ViewportToolMode,
} from './camera'
import type { PartTransform } from './placementMath'

withDefaults(
  defineProps<{
    camera: SceneCameraPose
    cameraRequest?: ViewportCameraRequest | null
    parts?: readonly ViewportPartItem[]
    selectedPartId?: string | null
    highlightedPin?: ViewportPinHighlight | null
    activeTool?: ViewportToolMode
    gridSnapM?: number
    placing?: ViewportPlacingSpec | null
  }>(),
  {
    cameraRequest: null,
    parts: () => [],
    selectedPartId: null,
    highlightedPin: null,
    activeTool: 'select',
    gridSnapM: 0.005,
    placing: null,
  },
)

const emit = defineEmits<{
  cameraChange: [pose: SceneCameraPose]
  cameraMoveStart: []
  selectPart: [id: string | null]
  partTransformPreview: [id: string, transform: PartTransform]
  partTransformCommit: [id: string, transform: PartTransform]
  partTransformEnd: []
  placingPoseChange: [pose: { position: Vec3; yawRad: number } | null]
  modelError: [
    payload: { partInstanceId: string; partId: string; partName: string; message: string },
  ]
  hoverChange: [id: string | null]
  fps: [fps: number]
}>()

const rigRef = ref<InstanceType<typeof SceneRig> | null>(null)

function resolveCenterDropPosition(): Vec3 {
  return rigRef.value?.resolveCenterDropPosition() ?? [0, 0, 0]
}

defineExpose({
  resolveCenterDropPosition,
})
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
        ref="rigRef"
        :camera="camera"
        :camera-request="cameraRequest"
        :parts="parts"
        :selected-part-id="selectedPartId"
        :highlighted-pin="highlightedPin"
        :active-tool="activeTool"
        :grid-snap-m="gridSnapM"
        :placing="placing"
        @camera-change="emit('cameraChange', $event)"
        @camera-move-start="emit('cameraMoveStart')"
        @select-part="emit('selectPart', $event)"
        @part-transform-preview="(id, transform) => emit('partTransformPreview', id, transform)"
        @part-transform-commit="(id, transform) => emit('partTransformCommit', id, transform)"
        @part-transform-end="emit('partTransformEnd')"
        @placing-pose-change="emit('placingPoseChange', $event)"
        @model-error="emit('modelError', $event)"
        @hover-change="emit('hoverChange', $event)"
        @fps="emit('fps', $event)"
      />
    </TresCanvas>
  </div>
</template>
