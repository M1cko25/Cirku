<script setup lang="ts">
import { ref } from 'vue'
import { TresCanvas } from '@tresjs/core'
import { SCENE_DEFAULTS } from './defaults'
import SceneRig from './SceneRig.vue'
import type {
  SceneCameraPose,
  Vec3,
  ViewportCameraRequest,
  ViewportDraftWire,
  ViewportFloatingBadge,
  ViewportPartItem,
  ViewportPinHighlight,
  ViewportPinPick,
  ViewportPlacingSpec,
  ViewportProjectedBadge,
  ViewportToolMode,
  ViewportWireItem,
} from './camera'
import type { PartTransform } from './placementMath'

withDefaults(
  defineProps<{
    camera: SceneCameraPose
    cameraRequest?: ViewportCameraRequest | null
    parts?: readonly ViewportPartItem[]
    wires?: readonly ViewportWireItem[]
    selectedPartId?: string | null
    selectedWireId?: string | null
    highlightedPin?: ViewportPinHighlight | null
    highlightedWireIds?: readonly string[]
    highlightedNetPins?: readonly ViewportPinHighlight[]
    draftWire?: ViewportDraftWire | null
    floatingBadges?: readonly ViewportFloatingBadge[]
    activeTool?: ViewportToolMode
    gridSnapM?: number
    placing?: ViewportPlacingSpec | null
    locked?: boolean
  }>(),
  {
    cameraRequest: null,
    parts: () => [],
    wires: () => [],
    selectedPartId: null,
    selectedWireId: null,
    highlightedPin: null,
    highlightedWireIds: () => [],
    highlightedNetPins: () => [],
    draftWire: null,
    floatingBadges: () => [],
    activeTool: 'select',
    gridSnapM: 0.005,
    placing: null,
    locked: false,
  },
)

const emit = defineEmits<{
  cameraChange: [pose: SceneCameraPose]
  cameraMoveStart: []
  selectPart: [id: string | null]
  selectWire: [id: string | null]
  pinHover: [pick: ViewportPinPick | null]
  wireStart: [pick: ViewportPinPick]
  wireAddBend: [point: Vec3]
  wireFinish: [pick: ViewportPinPick]
  buttonPress: [partInstanceId: string, pressed: boolean]
  potChange: [partInstanceId: string, ratio: number]
  projectedBadges: [badges: ViewportProjectedBadge[]]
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
        :wires="wires"
        :selected-part-id="selectedPartId"
        :selected-wire-id="selectedWireId"
        :highlighted-pin="highlightedPin"
        :highlighted-wire-ids="highlightedWireIds"
        :highlighted-net-pins="highlightedNetPins"
        :draft-wire="draftWire"
        :floating-badges="floatingBadges"
        :active-tool="activeTool"
        :grid-snap-m="gridSnapM"
        :placing="placing"
        :locked="locked"
        @camera-change="emit('cameraChange', $event)"
        @camera-move-start="emit('cameraMoveStart')"
        @select-part="emit('selectPart', $event)"
        @select-wire="emit('selectWire', $event)"
        @pin-hover="emit('pinHover', $event)"
        @wire-start="emit('wireStart', $event)"
        @wire-add-bend="emit('wireAddBend', $event)"
        @wire-finish="emit('wireFinish', $event)"
        @button-press="(id, pressed) => emit('buttonPress', id, pressed)"
        @pot-change="(id, ratio) => emit('potChange', id, ratio)"
        @projected-badges="emit('projectedBadges', $event)"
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
