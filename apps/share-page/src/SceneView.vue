<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  CirkuViewport,
  GRAPHICS_PROFILES,
  type GraphicsLevel,
  type SceneCameraPose,
  type ViewportPartItem,
  type ViewportSceneModelItem,
  type ViewportWireItem,
} from '@cirku/scene'
import { copyCamera, type ViewerModel, type ViewerProject } from './viewModel'

const props = defineProps<{
  project: ViewerProject
  /** The share's saved camera; "Reset view" returns to it. */
  initialCamera: SceneCameraPose
  models: ViewerModel[]
  selectedPartId: string | null
  highlightedWireIds: string[]
  phone: boolean
}>()

const emit = defineEmits<{ 'select-part': [id: string | null] }>()

// Low graphics by default: fast on weak laptops and phones (spec A).
const level = ref<GraphicsLevel>('low')
const graphics = computed(() => GRAPHICS_PROFILES[level.value])

const camera = ref<SceneCameraPose>(copyCamera(props.initialCamera))
function resetView() {
  camera.value = copyCamera(props.initialCamera)
}

const parts = computed<ViewportPartItem[]>(() =>
  props.project.parts.map((p) => ({
    id: p.id,
    partId: p.partId,
    name: p.name,
    category: p.custom ? undefined : p.category,
    modelUrl: p.modelUrl,
    ledColor: p.ledColor,
    ledBrightness: 0,
    position: p.position,
    rotation: p.rotation,
    scale: p.scale,
    visible: true,
  })),
)

const wires = computed<ViewportWireItem[]>(() =>
  props.project.wires.map((w) => ({
    id: w.id,
    from: { partInstanceId: w.from.partInstanceId, pinId: w.from.pinId },
    to: { partInstanceId: w.to.partInstanceId, pinId: w.to.pinId },
    color: w.color,
    style: w.style,
    bends3d: w.bends3d,
    endA: w.endA,
    endB: w.endB,
    bendCorner: w.bendCorner,
  })),
)

const sceneModels = computed<ViewportSceneModelItem[]>(() =>
  props.models.map((m) => ({ ...m, locked: true })),
)

const boxNote = computed(() => {
  const names = props.project.boxParts
  if (names.length === 0) return ''
  return `Shown as boxes (no 3D model): ${names.join(', ')}`
})
</script>

<template>
  <div class="scene">
    <CirkuViewport
      :camera="camera"
      :parts="parts"
      :wires="wires"
      :models="sceneModels"
      :water="project.water"
      :fire="project.fire"
      :selected-part-id="selectedPartId"
      :highlighted-wire-ids="highlightedWireIds"
      :graphics="graphics"
      active-tool="view"
      locked
      @camera-change="camera = $event"
      @select-part="emit('select-part', $event)"
    />
    <p v-if="!phone" class="hint">Drag to turn · scroll to zoom · right-drag to move</p>
    <p v-if="boxNote" class="box-note">{{ boxNote }}</p>
    <div class="scene-controls">
      <button type="button" class="button small" @click="resetView">Reset view</button>
      <div class="segmented" role="group" aria-label="Graphics">
        <span class="seg-label">Graphics</span>
        <button
          type="button"
          :class="{ active: level === 'low' }"
          :aria-pressed="level === 'low'"
          @click="level = 'low'"
        >
          Low
        </button>
        <button
          type="button"
          :class="{ active: level === 'high' }"
          :aria-pressed="level === 'high'"
          @click="level = 'high'"
        >
          High
        </button>
      </div>
    </div>
  </div>
</template>
