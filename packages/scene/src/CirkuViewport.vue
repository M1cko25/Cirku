<script setup lang="ts">
import { computed, ref } from 'vue'
import { TresCanvas } from '@tresjs/core'
import { PCFShadowMap, PCFSoftShadowMap } from 'three'
import {
  GRAPHICS_PROFILES,
  resolveFrameLimit,
  resolvePixelRatio,
  simplifyLighting,
  type GraphicsProfile,
} from './graphics'
import SceneRig from './SceneRig.vue'
import type { RenderedCameraFrame } from './cameraRenderer'
import type {
  SceneCameraPose,
  Vec3,
  ViewportCameraRequest,
  ViewportControlHover,
  ViewportDraftWire,
  ViewportFloatingBadge,
  ViewportPartItem,
  ViewportPinHighlight,
  ViewportPinPick,
  ViewportMountHit,
  ViewportMountLink,
  ViewportCameraItem,
  ViewportCameraRequest3D,
  ViewportMountTarget,
  ViewportPlacingSpec,
  ViewportProjectedBadge,
  ViewportSensorBeam,
  ViewportToolMode,
  ViewportWireItem,
} from './camera'
import type { PartTransform } from './placementMath'
import type { ScreenRect, SelectMode } from './selectionMath'
import type { ViewportSceneModelItem } from './modelSetupVisuals'
import type { SnapPreview } from './wiringFeel'
import {
  computeDayNightLighting,
  type ViewportDayNightState,
  type ViewportPersonItem,
  type ViewportZoneItem,
} from './worldVisuals'
import type { ViewportNetworkOverlay } from './networkVisuals'
import type { WaterEnd } from '@cirku/project-format'
import type { ViewportFire } from './fireVisuals'
import type { ViewportWater } from './waterVisuals'

const props = withDefaults(
  defineProps<{
    camera: SceneCameraPose
    cameraRequest?: ViewportCameraRequest | null
    parts?: readonly ViewportPartItem[]
    wires?: readonly ViewportWireItem[]
    models?: readonly ViewportSceneModelItem[]
    zones?: readonly ViewportZoneItem[]
    /** Wi-Fi range rings and signal lines (Phase 5). */
    network?: ViewportNetworkOverlay | null
    people?: readonly ViewportPersonItem[]
    /** Tanks, pots, taps, hoses, puddles and rain (Water Simulation v1). */
    water?: ViewportWater | null
    /** Candles, fires, smoke and burnable boxes (Fire and Smoke Simulation v1). */
    fire?: ViewportFire | null
    dayNight?: ViewportDayNightState
    drawingPathPersonId?: string | null
    selectedPartId?: string | null
    selectedPartIds?: readonly string[]
    selectedWireId?: string | null
    selectedModelId?: string | null
    highlightedPin?: ViewportPinHighlight | null
    highlightedWireIds?: readonly string[]
    highlightedNetPins?: readonly ViewportPinHighlight[]
    occupiedPinKeys?: readonly string[]
    draftWire?: ViewportDraftWire | null
    floatingBadges?: readonly ViewportFloatingBadge[]
    activeTool?: ViewportToolMode
    gridSnapM?: number
    placing?: ViewportPlacingSpec | null
    /** Parts a board being placed can mount on, with the ghost pose (9.17). */
    mountTargets?: readonly ViewportMountTarget[]
    /** Mounted boards (they follow their host while it is dragged). */
    mountLinks?: readonly ViewportMountLink[]
    /** Camera parts: view cone while selected, offscreen renders (9.2, 9.5). */
    cameras?: readonly ViewportCameraItem[]
    /** Beam of the selected obstacle sensor. */
    sensorBeam?: ViewportSensorBeam | null
    locked?: boolean
    /** Graphics quality (step 3.10). Rendering only; never affects the simulation. */
    graphics?: GraphicsProfile
  }>(),
  {
    graphics: () => GRAPHICS_PROFILES.high,
    cameraRequest: null,
    parts: () => [],
    wires: () => [],
    models: () => [],
    zones: () => [],
    network: null,
    people: () => [],
    water: null,
    fire: null,
    dayNight: () => ({ hourOfDay: 12, active: false }),
    drawingPathPersonId: null,
    selectedPartId: null,
    selectedPartIds: () => [],
    selectedWireId: null,
    selectedModelId: null,
    highlightedPin: null,
    highlightedWireIds: () => [],
    highlightedNetPins: () => [],
    occupiedPinKeys: () => [],
    draftWire: null,
    floatingBadges: () => [],
    activeTool: 'select',
    gridSnapM: 0.005,
    placing: null,
    mountTargets: () => [],
    mountLinks: () => [],
    cameras: () => [],
    sensorBeam: null,
    locked: false,
  },
)

const emit = defineEmits<{
  cameraChange: [pose: SceneCameraPose]
  cameraMoveStart: []
  selectPart: [id: string | null]
  selectParts: [ids: string[], mode: SelectMode]
  boxSelectRect: [rect: ScreenRect | null]
  partsTransformCommit: [items: { id: string; transform: PartTransform }[]]
  selectWire: [id: string | null]
  selectModel: [id: string | null]
  modelTransformCommit: [id: string, transform: PartTransform]
  pinHover: [pick: ViewportPinPick | null]
  snapPreview: [preview: SnapPreview | null]
  wireStart: [pick: ViewportPinPick]
  wireAddBend: [point: Vec3]
  wireFinish: [pick: ViewportPinPick]
  buttonPress: [partInstanceId: string, pressed: boolean]
  potChange: [partInstanceId: string, ratio: number]
  switchToggle: [partInstanceId: string]
  dipToggle: [partInstanceId: string, index: number]
  keypadPress: [partInstanceId: string, key: string, pressed: boolean]
  touchInteract: [partInstanceId: string, pressed: boolean]
  rfidCardDrag: [partInstanceId: string, position: Vec3]
  irKeyPress: [partInstanceId: string, key: string, pressed: boolean]
  controlPress: [partInstanceId: string, controlId: string, pressed: boolean]
  knobClick: [partInstanceId: string, knobId: string, screenX: number, screenY: number]
  controlHover: [hover: ViewportControlHover | null]
  benchSupplyKnob: [
    partInstanceId: string,
    control: 'voltage' | 'current',
    steps: number,
    fine: boolean,
  ]
  benchSupplyOutputToggle: [partInstanceId: string]
  projectedBadges: [badges: ViewportProjectedBadge[]]
  partTransformPreview: [id: string, transform: PartTransform]
  partTransformCommit: [id: string, transform: PartTransform]
  partTransformEnd: []
  moveRefused: [message: string]
  placingPoseChange: [
    pose: { position: Vec3; yawRad: number; rotation?: PartTransform['rotation'] } | null,
  ]
  placingMountChange: [hit: ViewportMountHit | null]
  modelError: [
    payload: { partInstanceId: string; partId: string; partName: string; message: string },
  ]
  hoverChange: [id: string | null]
  zoneResizeCommit: [zoneId: string, min: Vec3, max: Vec3]
  personSelect: [personId: string]
  waterItemSelect: [itemId: string]
  waterHoseSelect: [hoseId: string]
  waterItemMove: [itemId: string, position: Vec3]
  waterHosePick: [end: WaterEnd]
  fireItemSelect: [itemId: string]
  fireItemMove: [itemId: string, position: Vec3]
  personWaypointAdd: [personId: string, point: Vec3]
  personWaypointMove: [personId: string, index: number, point: Vec3]
  personWaypointDelete: [personId: string, index: number]
  fps: [fps: number]
  cameraFrame: [cameraId: string, frame: RenderedCameraFrame]
}>()

const lighting = computed(() => {
  const l = computeDayNightLighting(props.dayNight.hourOfDay, props.dayNight.active)
  return props.graphics.simpleLighting ? simplifyLighting(l) : l
})

const frameLimit = computed(() => resolveFrameLimit(props.graphics))
const pixelRatio = computed(() =>
  resolvePixelRatio(props.graphics, typeof window === 'undefined' ? 1 : window.devicePixelRatio),
)

const rigRef = ref<InstanceType<typeof SceneRig> | null>(null)

function resolveCenterDropPosition(): Vec3 {
  return rigRef.value?.resolveCenterDropPosition() ?? [0, 0, 0]
}

function captureThumbnail(width?: number, height?: number): Promise<Blob | null> {
  return rigRef.value?.captureThumbnail(width, height) ?? Promise.resolve(null)
}

function renderCameraFrame(req: ViewportCameraRequest3D): RenderedCameraFrame | null {
  return rigRef.value?.renderCameraFrame(req) ?? null
}

defineExpose({
  resolveCenterDropPosition,
  captureThumbnail,
  renderCameraFrame,
})
</script>

<template>
  <div
    :style="{
      position: 'relative',
      width: '100%',
      height: '100%',
      overflow: 'hidden',
      backgroundColor: lighting.backgroundColor,
    }"
    @contextmenu.prevent
  >
    <TresCanvas
      :clear-color="lighting.backgroundColor"
      :shadows="graphics.shadows"
      :shadow-map-type="graphics.softShadows ? PCFSoftShadowMap : PCFShadowMap"
      :dpr="pixelRatio"
      :fps-limit="frameLimit"
      style="display: block; width: 100%; height: 100%"
    >
      <SceneRig
        ref="rigRef"
        :camera="camera"
        :camera-request="cameraRequest"
        :parts="parts"
        :wires="wires"
        :models="models"
        :zones="zones"
        :network="network"
        :people="people"
        :water="water"
        :fire="fire"
        :day-night="dayNight"
        :drawing-path-person-id="drawingPathPersonId"
        :selected-part-id="selectedPartId"
        :selected-part-ids="selectedPartIds"
        :selected-wire-id="selectedWireId"
        :selected-model-id="selectedModelId"
        :highlighted-pin="highlightedPin"
        :highlighted-wire-ids="highlightedWireIds"
        :highlighted-net-pins="highlightedNetPins"
        :occupied-pin-keys="occupiedPinKeys"
        :draft-wire="draftWire"
        :floating-badges="floatingBadges"
        :active-tool="activeTool"
        :grid-snap-m="gridSnapM"
        :placing="placing"
        :mount-targets="mountTargets"
        :mount-links="mountLinks"
        :cameras="cameras"
        :sensor-beam="sensorBeam"
        :locked="locked"
        :graphics="graphics"
        @camera-change="emit('cameraChange', $event)"
        @camera-move-start="emit('cameraMoveStart')"
        @select-part="emit('selectPart', $event)"
        @select-parts="(ids, mode) => emit('selectParts', ids, mode)"
        @box-select-rect="emit('boxSelectRect', $event)"
        @parts-transform-commit="emit('partsTransformCommit', $event)"
        @select-wire="emit('selectWire', $event)"
        @select-model="emit('selectModel', $event)"
        @model-transform-commit="(id, transform) => emit('modelTransformCommit', id, transform)"
        @pin-hover="emit('pinHover', $event)"
        @snap-preview="emit('snapPreview', $event)"
        @wire-start="emit('wireStart', $event)"
        @wire-add-bend="emit('wireAddBend', $event)"
        @wire-finish="emit('wireFinish', $event)"
        @button-press="(id, pressed) => emit('buttonPress', id, pressed)"
        @pot-change="(id, ratio) => emit('potChange', id, ratio)"
        @switch-toggle="emit('switchToggle', $event)"
        @dip-toggle="(id, idx) => emit('dipToggle', id, idx)"
        @keypad-press="(id, key, pressed) => emit('keypadPress', id, key, pressed)"
        @touch-interact="(id, pressed) => emit('touchInteract', id, pressed)"
        @rfid-card-drag="(id, position) => emit('rfidCardDrag', id, position)"
        @ir-key-press="(id, key, pressed) => emit('irKeyPress', id, key, pressed)"
        @control-press="(id, control, pressed) => emit('controlPress', id, control, pressed)"
        @knob-click="(id, knob, x, y) => emit('knobClick', id, knob, x, y)"
        @control-hover="emit('controlHover', $event)"
        @bench-supply-knob="
          (id, control, steps, fine) => emit('benchSupplyKnob', id, control, steps, fine)
        "
        @bench-supply-output-toggle="emit('benchSupplyOutputToggle', $event)"
        @projected-badges="emit('projectedBadges', $event)"
        @part-transform-preview="(id, transform) => emit('partTransformPreview', id, transform)"
        @part-transform-commit="(id, transform) => emit('partTransformCommit', id, transform)"
        @part-transform-end="emit('partTransformEnd')"
        @move-refused="(message: string) => emit('moveRefused', message)"
        @placing-pose-change="emit('placingPoseChange', $event)"
        @placing-mount-change="emit('placingMountChange', $event)"
        @model-error="emit('modelError', $event)"
        @hover-change="emit('hoverChange', $event)"
        @zone-resize-commit="(zoneId, min, max) => emit('zoneResizeCommit', zoneId, min, max)"
        @person-select="emit('personSelect', $event)"
        @water-item-select="emit('waterItemSelect', $event)"
        @water-hose-select="emit('waterHoseSelect', $event)"
        @water-item-move="(id, position) => emit('waterItemMove', id, position)"
        @water-hose-pick="emit('waterHosePick', $event)"
        @fire-item-select="emit('fireItemSelect', $event)"
        @fire-item-move="(id, position) => emit('fireItemMove', id, position)"
        @person-waypoint-add="(personId, point) => emit('personWaypointAdd', personId, point)"
        @person-waypoint-move="
          (personId, index, point) => emit('personWaypointMove', personId, index, point)
        "
        @person-waypoint-delete="(personId, index) => emit('personWaypointDelete', personId, index)"
        @fps="emit('fps', $event)"
        @camera-frame="(id, frame) => emit('cameraFrame', id, frame)"
      />
    </TresCanvas>
  </div>
</template>
