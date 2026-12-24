<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  CirkuViewport,
  GRAPHICS_PROFILES,
  type GraphicsLevel,
  type SceneCameraPose,
  type ViewportDayNightState,
  type ViewportPartItem,
  type ViewportPersonItem,
  type ViewportSceneModelItem,
  type ViewportWireItem,
} from '@cirku/scene'
import type { Run } from './run'
import { copyCamera, type ViewerModel, type ViewerProject } from './viewModel'

const props = defineProps<{
  project: ViewerProject
  /** The share's saved camera; "Reset view" returns to it. */
  initialCamera: SceneCameraPose
  models: ViewerModel[]
  selectedPartId: string | null
  highlightedWireIds: string[]
  phone: boolean
  /** Null when the project can't run on the page. */
  run: Run | null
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
    ...props.run?.livePart(p.id),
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
  props.models.filter((m) => !moving.value.has(m.id)).map((m) => ({ ...m, locked: true })),
)

/** Files that belong to a moving object are drawn with it, not as scenery. */
const moving = computed(
  () => new Set(props.project.movers.filter((m) => m.kind === 'model').map((m) => m.modelId)),
)
const people = computed<ViewportPersonItem[]>(() => {
  const now = new Map(props.run?.state.people.map((p) => [p.id, p]))
  return props.project.movers.map((m) => {
    const state = now.get(m.id)
    return {
      ...m,
      glbBase64:
        m.kind === 'model' ? props.models.find((x) => x.id === m.modelId)?.glbBase64 : undefined,
      rolledM: state?.rolledM ?? 0,
      position: state ? [...state.position] : m.position,
      yawRad: state?.yawRad ?? m.yawRad,
      // The path itself is only for editing.
      waypoints: [],
      loopMode: 'once',
      selected: false,
      isDrawingPath: false,
    }
  })
})

const water = computed(() => {
  const { water } = props.project
  if (!water || !props.run?.isLive()) return water
  const { state, rain } = props.run
  return { ...water, rain, state: state.water, paused: state.status !== 'running' }
})
const fire = computed(() => {
  const { fire } = props.project
  if (!fire || !props.run?.isLive()) return fire
  const { state } = props.run
  return { ...fire, state: state.fire, paused: state.status !== 'running' }
})
const dayNight = computed<ViewportDayNightState | undefined>(() =>
  props.run?.usesDayNight ? { hourOfDay: props.run.state.hour, active: true } : undefined,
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
      :people="people"
      :day-night="dayNight"
      :water="water"
      :fire="fire"
      :selected-part-id="selectedPartId"
      :highlighted-wire-ids="highlightedWireIds"
      :graphics="graphics"
      active-tool="view"
      locked
      @camera-change="camera = $event"
      @select-part="emit('select-part', $event)"
      @button-press="(id, on) => run?.pressButton(id, on)"
      @pot-change="(id, ratio) => run?.turnPot(id, ratio)"
      @switch-toggle="(id) => run?.toggleSwitch(id)"
      @dip-toggle="(id, index) => run?.toggleDip(id, index)"
      @keypad-press="(id, key, on) => run?.pressKey(id, key, on)"
      @touch-interact="(id, on) => run?.touch(id, on)"
      @rfid-card-drag="(id, position) => run?.moveCard(id, position)"
      @ir-key-press="(id, key, on) => run?.pressRemote(id, key, on)"
      @bench-supply-knob="(id, knob, steps, fine) => run?.turnBenchKnob(id, knob, steps, fine)"
      @bench-supply-output-toggle="(id) => run?.toggleBenchOutput(id)"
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
