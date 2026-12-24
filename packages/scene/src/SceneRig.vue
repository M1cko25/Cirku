<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { useLoop, useTres } from '@tresjs/core'
import {
  CircleGeometry,
  type DirectionalLight,
  Group,
  BufferAttribute,
  BufferGeometry,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Matrix3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MOUSE,
  Object3D,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  ShadowMaterial,
  SphereGeometry,
  type Texture,
  type WebGLRenderer,
  Vector2,
  Vector3,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import {
  easeOutCubic,
  getFocusPose,
  getHomePose,
  getPresetPose,
  lerpVec3,
  roundVec3,
  type SceneCameraPose,
  type SceneCameraPreset,
  type Vec3,
  type ViewportBenchSupplyState,
  type ViewportBoardLedState,
  type ViewportCameraRequest,
  type ViewportControlHover,
  type ViewportDraftWire,
  type ViewportNeoPixelVisualState,
  type ViewportLcdVisualState,
  type ViewportMotorVisualState,
  type ViewportBuzzerVisualState,
  type ViewportRgbVisualState,
  type ViewportOledVisualState,
  type ViewportSeg7VisualState,
  type ViewportSolenoidVisualState,
  type ViewportFloatingBadge,
  type ViewportPartItem,
  type ViewportPinHighlight,
  type ViewportPinPick,
  type ViewportMountHit,
  type ViewportMountLink,
  type ViewportCameraItem,
  type ViewportSensorBeam,
  type ViewportCameraRequest3D,
  type ViewportMountTarget,
  type ViewportPlacingSpec,
  type ViewportRelayVisualState,
  type ViewportProjectedBadge,
  type ViewportToolMode,
  type ViewportWireItem,
} from './camera'
import { SCENE_DEFAULTS } from './defaults'
import {
  boundsOfPoints,
  boxSelectHits,
  rectFromCorners,
  selectModeFromModifiers,
  type ScreenRect,
  type SelectMode,
} from './selectionMath'
import { createMetricGridMaterial } from './gridMaterial'
import {
  instantiateGhostModel,
  instantiatePartModel,
  instantiateSceneModel,
  loadGlbFromBase64,
  loadPartModel,
  type ModelBounds,
} from './modelCache'
import {
  applyModelMovingParts,
  createMountPointMarker,
  type ViewportSceneModelItem,
} from './modelSetupVisuals'
import {
  breadboardHoleToWorld,
  findNearestHoleLocal,
  getBreadboardGrid,
  isBreadboardPartId,
  isSnapHostPartId,
  KNOWN_THROUGH_HOLE_PINS,
  collectTakenHoles,
  explainBreadboardSnap,
  findTakenHoleContacts,
  rotateXZ,
  yawRadFromQuat,
  type LocalPinOffset,
  type PlacedBreadboardRef,
} from './breadboardSnap'
import {
  magnetRadiusM,
  pinPickRadiusPx,
  SEAT_LIFT_M,
  SEAT_SLIDE_MS,
  seatLiftAt,
  snapHoleWorldPositions,
  snapPreviewOf,
  type SnapPreview,
} from './wiringFeel'
import {
  clampAboveFloor,
  estimateStandInSize,
  pickSurfaceHit,
  ROTATE_SNAP_RAD,
  snapPlacementPosition,
  transformsEqual,
  type PartTransform,
  type SurfaceHitCandidate,
} from './placementMath'
import { applyBenchSupplyVisual, findBenchSupplyControl } from './benchSupplyVisuals'
import {
  applyBoardLedStates,
  applyButtonCapState,
  applyDipSwitchState,
  applyIrRemoteState,
  applyKeypadState,
  applyLedGlow,
  applyLedLensTint,
  applyNeoPixelColors,
  applyRgbLed,
  applySoundRings,
  applySwitchLeverState,
  applyTouchSensorState,
  applyLcdScreen,
  applyMotorAngle,
  applyOledScreen,
  applySeg7Display,
  applyFloatLevel,
  applySolenoidLatch,
  FLOAT_SWITCH_PART_ID,
  MOTOR_FULL_SPEED_RAD_PER_S,
  applyRelayVisual,
  applyServoAngle,
  applyPotKnobState,
  boundsFromStandInSize,
  createErrorStandIn,
  createLandingFootprint,
  createLoadingStandIn,
  createOutlineBox,
  createPinHighlightMarker,
  disposeOwnedVisual,
  findDipSwitchIndex,
  findIrRemoteKey,
  findKeypadKey,
  setPinHighlightOccupied,
} from './partVisuals'
import {
  createDraftWireVisual,
  createWireBatch,
  defaultWireEndType,
  WIRE_OUTLINE_COLOR,
  type WireBatchItem,
  type WireEndType,
  type WireJoint,
  resolveWireHit,
} from './wireGeometry'
import { bendInsertIndex, type LaidOutWire } from './wireLayout'
import {
  FAR_DETAIL_DISTANCE_M,
  GRAPHICS_PROFILES,
  simplifyLighting,
  SMALL_DETAIL_RADIUS_M,
  type GraphicsProfile,
} from './graphics'
import {
  applyZoneHandleDrag,
  computeDayNightLighting,
  createMovingFigureGroup,
  createPersonPathGroup,
  movingFigureKey,
  rollBallFigure,
  createZoneVisualGroup,
  type ViewportDayNightState,
  type ViewportPersonItem,
  type ViewportZoneItem,
  type ZoneHandleDescriptor,
} from './worldVisuals'
import { createNetworkOverlayGroup, type ViewportNetworkOverlay } from './networkVisuals'
import { RFID_CARD_PART_IDS } from '@cirku/parts'
import type { PartControl } from '@cirku/parts/sdk'
import { getWireJointKind } from '@cirku/parts/wire-joints'
import {
  applyKnobs,
  applyPressedControls,
  findControlHit,
  knobsEqual,
  type ControlHit,
  type ViewportKnob,
} from './partControls'
import { lensWorldPose, viewConeSegments } from './cameraPose'
import {
  CameraFramePump,
  CameraSceneRenderer,
  type CameraPumpEntry,
  type RenderedCameraFrame,
} from './cameraRenderer'
import {
  FACING_DOWN,
  isHoseInlinePart,
  isHoseSourcePart,
  type FireItem,
  waterContainerAt,
  waterDropPose,
  type WaterEnd,
  type WaterItem,
  type WaterPose,
} from '@cirku/project-format'
import { FireView, setModelCharred, type ViewportFire } from './fireVisuals'
import { WaterView, type ViewportWater } from './waterVisuals'

const props = withDefaults(
  defineProps<{
    camera: SceneCameraPose
    cameraRequest: ViewportCameraRequest | null
    parts: readonly ViewportPartItem[]
    wires?: readonly ViewportWireItem[]
    models?: readonly ViewportSceneModelItem[]
    zones?: readonly ViewportZoneItem[]
    network?: ViewportNetworkOverlay | null
    people?: readonly ViewportPersonItem[]
    /** Tanks, pots, taps, hoses, puddles and rain (Water Simulation v1). */
    water?: ViewportWater | null
    /** Candles, fires, smoke and burnable boxes (Fire and Smoke Simulation v1). */
    fire?: ViewportFire | null
    dayNight?: ViewportDayNightState
    drawingPathPersonId?: string | null
    selectedPartId: string | null
    /** Every selected part (the active one is `selectedPartId`). */
    selectedPartIds?: readonly string[]
    selectedWireId?: string | null
    /** Bend handle picked on the selected wire (Wire Hop-overs v1); `null` = none. */
    selectedWireBendIndex?: number | null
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
    mountTargets?: readonly ViewportMountTarget[]
    mountLinks?: readonly ViewportMountLink[]
    /** Camera parts (9.2, 9.5): view cone while selected, offscreen renders for the Camera panel and the simulation. */
    cameras?: readonly ViewportCameraItem[]
    /** Beam of the selected obstacle sensor. */
    sensorBeam?: ViewportSensorBeam | null
    locked?: boolean
    graphics?: GraphicsProfile
  }>(),
  {
    graphics: () => GRAPHICS_PROFILES.high,
    wires: () => [],
    models: () => [],
    zones: () => [],
    network: null,
    people: () => [],
    water: null,
    fire: null,
    dayNight: () => ({ hourOfDay: 12, active: false }),
    drawingPathPersonId: null,
    selectedPartIds: () => [],
    selectedWireId: null,
    selectedWireBendIndex: null,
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
  /** Click or box on parts with Shift (add) / Ctrl (remove) / nothing (replace). */
  selectParts: [ids: string[], mode: SelectMode]
  /** The selection box while dragging, in canvas pixels (`null` when finished). */
  boxSelectRect: [rect: ScreenRect | null]
  /** A Move/Rotate of several parts: ONE commit for all of them. */
  partsTransformCommit: [items: { id: string; transform: PartTransform }[]]
  selectWire: [id: string | null]
  /** A bend handle of the selected wire was clicked (or `null` to clear). */
  selectWireBend: [index: number | null]
  /** New bend list for a wire after dragging, adding or removing a bend: ONE commit. */
  wireBendsCommit: [wireId: string, bends3d: Vec3[]]
  selectModel: [id: string | null]
  modelTransformCommit: [id: string, transform: PartTransform]
  pinHover: [pick: ViewportPinPick | null]
  /** Green/amber snap hint while placing or sliding a part (7.12); `null` clears it. */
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
  /** An RFID card dragged while running: where it is now. */
  rfidCardDrag: [partInstanceId: string, position: Vec3]
  irKeyPress: [partInstanceId: string, key: string, pressed: boolean]
  /** A control of a user-built part was pressed or let go on the model. */
  controlPress: [partInstanceId: string, controlId: string, pressed: boolean]
  /** A screw or potentiometer was clicked; the position is inside the viewport. */
  knobClick: [partInstanceId: string, knobId: string, screenX: number, screenY: number]
  /** The control under the pointer, for its tooltip. */
  controlHover: [hover: ViewportControlHover | null]
  /** Mouse wheel over a bench supply knob while running: `steps` > 0 turns it clockwise. */
  benchSupplyKnob: [
    partInstanceId: string,
    control: 'voltage' | 'current',
    steps: number,
    fine: boolean,
  ]
  /** OUTPUT button clicked on a bench supply while running. */
  benchSupplyOutputToggle: [partInstanceId: string]
  projectedBadges: [badges: ViewportProjectedBadge[]]
  partTransformPreview: [id: string, transform: PartTransform]
  partTransformCommit: [id: string, transform: PartTransform]
  partTransformEnd: []
  /** A move was undone because a leg would share a hole with a wire end or another leg. */
  moveRefused: [message: string]
  /** `rotation` only when the place turns the part (the sensor holder of a tank). */
  placingPoseChange: [
    pose: { position: Vec3; yawRad: number; rotation?: PartTransform['rotation'] } | null,
  ]
  /** The ghost is over a header it fits, or a host it does not fit (9.17); `null` = over nothing. */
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
  fireItemSelect: [itemId: string]
  fireItemMove: [itemId: string, position: Vec3]
  /** A click while "Draw hose" is on: what the hose starts or ends at. */
  waterHosePick: [end: WaterEnd]
  personWaypointAdd: [personId: string, point: Vec3]
  personWaypointMove: [personId: string, index: number, point: Vec3]
  personWaypointDelete: [personId: string, index: number]
  fps: [fps: number]
  /** A preview frame of a camera the Camera panel shows (rendered on the viewport clock). */
  cameraFrame: [cameraId: string, frame: RenderedCameraFrame]
}>()

const sceneLighting = computed(() => {
  const lighting = computeDayNightLighting(props.dayNight.hourOfDay, props.dayNight.active)
  return props.graphics.simpleLighting ? simplifyLighting(lighting) : lighting
})

const { camera: activeCamera, renderer, scene } = useTres()
const { onBeforeRender } = useLoop()

const keyLight = shallowRef<DirectionalLight | null>(null)
const gridGeometry = new PlaneGeometry(SCENE_DEFAULTS.gridPlaneSizeM, SCENE_DEFAULTS.gridPlaneSizeM)
const gridMaterial = createMetricGridMaterial()
const shadowPlaneGeometry = new PlaneGeometry(4, 4)
const shadowPlaneMaterial = new ShadowMaterial({ opacity: 0.12 })

const partsRoot = new Group()
partsRoot.name = 'cirku-parts-root'

const wiresRoot = new Group()
wiresRoot.name = 'cirku-wires-root'

const wireHandlesRoot = new Group()
wireHandlesRoot.name = 'cirku-wire-bend-handles'
const draftWireRoot = new Group()
draftWireRoot.name = 'cirku-draft-wire-root'

const netPinsRoot = new Group()
netPinsRoot.name = 'cirku-net-pins-root'

const ghostRoot = new Group()
ghostRoot.name = 'cirku-placing-ghost'
ghostRoot.visible = false

const zonesRoot = new Group()
zonesRoot.name = 'cirku-zones-root'
const networkRoot = new Group()
networkRoot.name = 'cirku-network-root'

const peopleRoot = new Group()
peopleRoot.name = 'cirku-people-root'

const waterView = new WaterView((id) => {
  const entry = partEntries.get(id)
  if (!entry) return null
  entry.group.updateMatrixWorld()
  return { partId: entry.partId, matrix: entry.group.matrixWorld }
}, props.graphics.level === 'low')

const fireView = new FireView(props.graphics.level)

const personPathsRoot = new Group()
personPathsRoot.name = 'cirku-person-paths-root'

const modelsRoot = new Group()
modelsRoot.name = 'cirku-scene-models-root'

const pinHighlightMarker = createPinHighlightMarker()

const raycaster = new Raycaster()
const floorPlane = new Plane(new Vector3(0, 1, 0), 0)
const tempNdc = new Vector2()
const tempVec = new Vector3()
const tempNormal = new Vector3()
const tempNormalMatrix = new Matrix3()

const MAX_FLOOR_REACH_M = 2.5
const CLICK_DRAG_THRESHOLD_PX = 4

interface PlacedPartEntry {
  id: string
  partId: string
  name: string
  category?: string
  modelUrl?: string
  ledColor?: string
  ledBrightness: number
  boardLeds?: ViewportBoardLedState
  servoAngleDeg?: number
  relayState?: ViewportRelayVisualState
  oledState?: ViewportOledVisualState
  seg7State?: ViewportSeg7VisualState
  lcdState?: ViewportLcdVisualState
  motorState?: ViewportMotorVisualState
  rgbState?: ViewportRgbVisualState
  buzzerState?: ViewportBuzzerVisualState
  /** Accumulated rotor angle in radians (visual only; advanced every frame while spinning). */
  motorAngle: number
  solenoidState?: ViewportSolenoidVisualState
  floatUp?: boolean
  neoPixelState?: ViewportNeoPixelVisualState
  pressed: boolean
  potRatio: number
  switchPosition: 0 | 1
  dipState: readonly boolean[]
  pressedKeypadKeys: readonly string[]
  touchLit: boolean
  pressedIrKey: string | null
  /** Library part whose controls it has (a copy keeps the original's). */
  controlPartId: string
  controls: readonly PartControl[]
  pressedControls: readonly string[]
  knobs: readonly ViewportKnob[]
  benchSupply?: ViewportBenchSupplyState
  group: Group
  content: Group | null
  contentOwned: boolean
  localPins: LocalPinOffset[]
  overrideMaterials: Material[]
  ownedTextures: Texture[]
  bounds: ModelBounds
  outline: LineSegments | null
  outlineKind: 'active' | 'selected' | 'hovered' | null
  loadToken: number
}

const partEntries = new Map<string, PlacedPartEntry>()
let wireBatch: Group | null = null
/** What `wireBatch` was built from, so it is only rebuilt when a wire looks different. */
let wireBatchKey = ''

/** Bend handle drag on the selected wire (Wire Hop-overs v1). */
interface BendDragState {
  wireId: string
  index: number
  bends: Vec3[]
  plane: Plane
  startClientX: number
  startClientY: number
  moved: boolean
}
let bendDrag: BendDragState | null = null
const BEND_HANDLE_RADIUS_M = 0.0011
const BREADBOARD_PITCH_M = 0.00254
const bendHandleGeometry = new SphereGeometry(BEND_HANDLE_RADIUS_M, 16, 12)
const bendHandleRingGeometry = new SphereGeometry(BEND_HANDLE_RADIUS_M * 1.35, 16, 12)
const bendHandleMaterial = new MeshBasicMaterial({ color: '#ffffff', depthTest: false })
const bendHandleActiveMaterial = new MeshBasicMaterial({
  color: WIRE_OUTLINE_COLOR,
  depthTest: false,
})
const bendHandleRingMaterial = new MeshBasicMaterial({
  color: WIRE_OUTLINE_COLOR,
  depthTest: false,
})
let occupiedPinKeySet = new Set<string>(props.occupiedPinKeys)
let draftWireVisual: Group | null = null
let hoveredWirePin: ViewportPinPick | null = null
let draftCursorWorld: Vec3 | null = null

function isWirePinOccupied(partInstanceId: string, pinId: string): boolean {
  return occupiedPinKeySet.has(`${partInstanceId}:${pinId}`)
}

let controls: OrbitControls | null = null
let transformControls: TransformControls | null = null
let resizeObserver: ResizeObserver | null = null
let activePreset: SceneCameraPreset = props.camera.preset
let isApplyingExternalPose = false
let shiftHeld = false
let altHeld = false
let hoveredPartId: string | null = null

let isGizmoDragging = false
let gizmoStartTransform: PartTransform | null = null
let gizmoTargetId: string | null = null

/** Invisible pivot the gizmo attaches to when several parts are selected. */
const groupPivot = new Object3D()
groupPivot.userData.groupPivot = true
interface GroupDragState {
  pivotPos: Vector3
  pivotQuat: Quaternion
  items: { id: string; pos: Vector3; quat: Quaternion; transform: PartTransform }[]
}
let groupDrag: GroupDragState | null = null

interface BoxDragState {
  startClientX: number
  startClientY: number
  mode: SelectMode
  active: boolean
}
let boxDrag: BoxDragState | null = null

interface SurfaceSlideState {
  partId: string
  startClientX: number
  startClientY: number
  moved: boolean
  startTransform: PartTransform
  offsetX: number
  offsetZ: number
  mode: SelectMode
  /** Every selected part when the dragged part belongs to a multi-selection. */
  group?: { id: string; startTransform: PartTransform }[]
}
let surfaceSlide: SurfaceSlideState | null = null

type WaterHit = { kind: 'item' | 'hose'; id: string }

/** A tank, pot or tap being dragged over the floor, with the parts that stand in it. */
interface WaterDragState {
  kind: 'water'
  item: WaterItem
  startClientX: number
  startClientY: number
  /** From the item to the grabbed spot. */
  offsetX: number
  offsetZ: number
  position: Vec3
  moved: boolean
  parts: { id: string; start: Vector3 }[]
}
/** A fire, smoke source or burnable box being dragged. */
interface FireDragState extends Omit<WaterDragState, 'kind' | 'item'> {
  kind: 'fire'
  item: FireItem
}
let itemDrag: WaterDragState | FireDragState | null = null

interface PointerClickState {
  clientX: number
  clientY: number
  hitPartId: string | null
  hitWireId: string | null
  hitPersonId?: string | null
  hitModelId?: string | null
  hitWater?: WaterHit | null
  hitFireId?: string | null
}
let pointerClick: PointerClickState | null = null

interface ActiveZoneDrag {
  zoneId: string
  axis: 0 | 1 | 2
  sign: -1 | 1
  initialMin: Vec3
  initialMax: Vec3
  currentMin: Vec3
  currentMax: Vec3
  dragPlane: Plane
}
let activeZoneDrag: ActiveZoneDrag | null = null

interface ActiveWaypointDrag {
  personId: string
  index: number
  currentPoint: Vec3
}
let activeWaypointDrag: ActiveWaypointDrag | null = null
let pathPreviewCursor: Vec3 | null = null

const zoneGroups = new Map<string, Group>()
const personFigureGroups = new Map<string, Group>()
const personPathGroups = new Map<string, Group>()

interface PlacedSceneModelEntry {
  id: string
  glbKey: string
  locked: boolean
  group: Group
  content: Group | null
  outline: LineSegments | null
  mountsGroup: Group
  bounds: ModelBounds
  loadToken: number
}
const sceneModelEntries = new Map<string, PlacedSceneModelEntry>()
let gizmoTargetKind: 'part' | 'model' | 'group' | null = null
let activeButtonPressId: string | null = null
let activeTouchPressId: string | null = null
let activeKeypadPress: { partId: string; key: string } | null = null
let activeIrKeyPress: { partId: string; key: string } | null = null
let activeControlPress: { partId: string; controlId: string } | null = null
let activePotDrag: {
  partId: string
  startX: number
  startY: number
  startRatio: number
} | null = null

let activeCardDrag: {
  partId: string
  startX: number
  startY: number
  offsetX: number
  offsetZ: number
  moved: boolean
} | null = null

function isButtonPartId(partId: string): boolean {
  return partId === 'button_6x6' || partId === 'button_12x12'
}

function isPotPartId(partId: string): boolean {
  return partId === 'pot_rotary_10k' || partId === 'pot_trimmer_10k'
}

function isSwitchPartId(partId: string): boolean {
  return partId === 'switch_toggle' || partId === 'switch_slide'
}

function isDipSwitchPartId(partId: string): boolean {
  return partId === 'dip_switch_4'
}

function isKeypadPartId(partId: string): boolean {
  return partId === 'keypad_4x4' || partId === 'shield_lcd_keypad' || partId === 'hat_sense'
}

function isTouchPartId(partId: string): boolean {
  return partId === 'touch_ttp223'
}

function isIrRemotePartId(partId: string): boolean {
  return partId === 'ir_remote_21'
}

function raycastEntrySubObject(ndcX: number, ndcY: number, entry: PlacedPartEntry) {
  const cam = activeCamera.value
  if (!cam || !entry.content) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  return raycaster.intersectObject(entry.content, true)[0] ?? null
}

/** The screw, button, switch, slider or tap spot under the pointer on this part. */
function controlUnderPointer(ndcX: number, ndcY: number, partId: string): ControlHit | null {
  const entry = partEntries.get(partId)
  if (!entry?.content || entry.contentOwned) return null
  if (entry.knobs.length === 0 && entry.controls.length === 0) return null
  const hit = raycastEntrySubObject(ndcX, ndcY, entry)
  return hit ? findControlHit(entry.content, hit.point, entry.knobs, entry.controls) : null
}

/** Clicking a screw or potentiometer opens its slider, stopped or running. */
function clickKnob(partId: string, event: PointerEvent) {
  const ndc = clientToNdc(event.clientX, event.clientY)
  const hit = ndc && controlUnderPointer(ndc.x, ndc.y, partId)
  if (hit?.kind !== 'knob') return
  const rect = renderer.domElement.getBoundingClientRect()
  emit('knobClick', partId, hit.knob.id, event.clientX - rect.left, event.clientY - rect.top)
}

let hoveredControlKey: string | null = null

function syncControlHover(partId: string | null, event?: PointerEvent) {
  const ndc = event && clientToNdc(event.clientX, event.clientY)
  const hit = partId && ndc ? controlUnderPointer(ndc.x, ndc.y, partId) : null
  // Buttons, switches and tap spots only do something while the simulation runs.
  const target =
    hit?.kind === 'knob' ? hit.knob : hit?.kind === 'control' && props.locked ? hit.control : null
  const key = target ? `${partId}|${target.id}` : null
  if (key === hoveredControlKey) return
  hoveredControlKey = key
  if (!target || !event) {
    emit('controlHover', null)
    return
  }
  const rect = renderer.domElement.getBoundingClientRect()
  emit('controlHover', {
    label: target.label,
    screenX: event.clientX - rect.left,
    screenY: event.clientY - rect.top,
  })
}

function onWindowControlRelease() {
  window.removeEventListener('pointerup', onWindowControlRelease)
  window.removeEventListener('pointercancel', onWindowControlRelease)
  if (controls) controls.enabled = true
  if (activeControlPress) {
    const { partId, controlId } = activeControlPress
    activeControlPress = null
    emit('controlPress', partId, controlId, false)
  }
}

function onWindowTouchRelease() {
  window.removeEventListener('pointerup', onWindowTouchRelease)
  window.removeEventListener('pointercancel', onWindowTouchRelease)
  if (controls) controls.enabled = true
  if (activeTouchPressId) {
    const id = activeTouchPressId
    activeTouchPressId = null
    emit('touchInteract', id, false)
  }
}

function onWindowKeypadRelease() {
  window.removeEventListener('pointerup', onWindowKeypadRelease)
  window.removeEventListener('pointercancel', onWindowKeypadRelease)
  if (controls) controls.enabled = true
  if (activeKeypadPress) {
    const { partId, key } = activeKeypadPress
    activeKeypadPress = null
    emit('keypadPress', partId, key, false)
  }
}

function onWindowIrKeyRelease() {
  window.removeEventListener('pointerup', onWindowIrKeyRelease)
  window.removeEventListener('pointercancel', onWindowIrKeyRelease)
  if (controls) controls.enabled = true
  if (activeIrKeyPress) {
    const { partId, key } = activeIrKeyPress
    activeIrKeyPress = null
    emit('irKeyPress', partId, key, false)
  }
}

function onWindowButtonRelease() {
  window.removeEventListener('pointerup', onWindowButtonRelease)
  window.removeEventListener('pointercancel', onWindowButtonRelease)
  if (controls) controls.enabled = true
  if (activeButtonPressId) {
    const id = activeButtonPressId
    activeButtonPressId = null
    emit('buttonPress', id, false)
  }
}

function benchSupplyStatesEqual(
  a: ViewportBenchSupplyState | undefined,
  b: ViewportBenchSupplyState | undefined,
): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.voltageText === b.voltageText &&
    a.currentText === b.currentText &&
    a.mode === b.mode &&
    a.outputOn === b.outputOn &&
    a.voltageKnob === b.voltageKnob &&
    a.currentKnob === b.currentKnob
  )
}

/** Part and bench supply control under the pointer (first part hit only). */
function raycastBenchSupplyControl(
  ndcX: number,
  ndcY: number,
): { partId: string; control: 'voltage' | 'current' | 'output' } | null {
  const cam = activeCamera.value
  if (!cam) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const targets: Object3D[] = []
  for (const entry of partEntries.values()) {
    if (entry.group.visible && entry.content && entry.benchSupply) targets.push(entry.content)
  }
  if (targets.length === 0) return null
  const hit = raycaster.intersectObjects(targets, true)[0]
  if (!hit) return null
  const control = findBenchSupplyControl(hit.object)
  if (!control) return null
  let cur: Object3D | null = hit.object
  while (cur) {
    if (typeof cur.userData.partInstanceId === 'string') {
      return { partId: cur.userData.partInstanceId, control }
    }
    cur = cur.parent
  }
  return null
}

/** Mouse wheel over a bench supply knob while running turns the knob instead of zooming. */
function onViewportWheel(event: WheelEvent) {
  if (!props.locked || event.deltaY === 0) return
  const ndc = clientToNdc(event.clientX, event.clientY)
  if (!ndc) return
  const hit = raycastBenchSupplyControl(ndc.x, ndc.y)
  if (!hit || hit.control === 'output') return
  event.preventDefault()
  event.stopPropagation()
  emit('benchSupplyKnob', hit.partId, hit.control, event.deltaY < 0 ? 1 : -1, event.shiftKey)
}

function onWindowCardMove(event: PointerEvent) {
  const drag = activeCardDrag
  if (!drag) return
  const dist = Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY)
  if (!drag.moved && dist < CLICK_DRAG_THRESHOLD_PX) return
  drag.moved = true
  const ndc = clientToNdc(event.clientX, event.clientY)
  const hit = ndc && raycastSurface(ndc.x, ndc.y, drag.partId)
  if (!hit) return
  emit('rfidCardDrag', drag.partId, [hit[0] + drag.offsetX, hit[1], hit[2] + drag.offsetZ])
}

function onWindowCardUp() {
  window.removeEventListener('pointermove', onWindowCardMove)
  window.removeEventListener('pointerup', onWindowCardUp)
  window.removeEventListener('pointercancel', onWindowCardUp)
  if (controls) controls.enabled = true
  activeCardDrag = null
}

function onWindowPotMove(event: PointerEvent) {
  if (!activePotDrag) return
  const dx = event.clientX - activePotDrag.startX
  const dy = activePotDrag.startY - event.clientY
  const delta = (dx + dy) / 140
  const next = Math.min(1, Math.max(0, Math.round((activePotDrag.startRatio + delta) * 100) / 100))
  emit('potChange', activePotDrag.partId, next)
}

function onWindowPotUp() {
  window.removeEventListener('pointermove', onWindowPotMove)
  window.removeEventListener('pointerup', onWindowPotUp)
  window.removeEventListener('pointercancel', onWindowPotUp)
  if (controls) controls.enabled = true
  activePotDrag = null
}

// Ghost visual resources for cleanup
let ghostContent: Group | null = null
let ghostContentOwned = false
let ghostLocalPins: LocalPinOffset[] = []
let ghostClonedMaterials: Material[] = []
let ghostOutline: LineSegments | null = null
let ghostFootprint: Group | null = null
let ghostLoadToken = 0
let lastGhostKey = ''

function extractLocalPinsFromGroup(content: Group): LocalPinOffset[] {
  const pins: LocalPinOffset[] = []
  content.updateMatrixWorld(true)
  content.traverse((obj) => {
    if (!obj.name.startsWith('pin_')) return
    const pinId = obj.name.slice(4)
    if (!pinId) return
    // Compute position relative to `content` root
    const p = obj.position.clone()
    let parent = obj.parent
    while (parent && parent !== content) {
      p.applyMatrix4(parent.matrix)
      parent = parent.parent
    }
    pins.push({ pinId, x: p.x, y: p.y, z: p.z })
  })
  return pins
}

function getPlacedBreadboards(excludeId?: string): PlacedBreadboardRef[] {
  const result: PlacedBreadboardRef[] = []
  for (const entry of partEntries.values()) {
    if (entry.id === excludeId || !entry.group.visible) continue
    if (!isSnapHostPartId(entry.partId)) continue
    const t = readGroupTransform(entry.group)
    result.push({
      id: entry.id,
      partId: entry.partId,
      position: t.position,
      rotation: t.rotation,
    })
  }
  return result
}

/**
 * Holes already holding a wire end or another part's leg, from the saved project (not the dragged
 * pose). Cached per set of moving parts; cleared when parts or wires change.
 */
let takenHolesCache: { key: string; taken: Set<string> } | null = null

function takenHolesExcept(excludeIds: readonly string[]): Set<string> {
  const key = [...excludeIds].sort().join(',')
  if (takenHolesCache?.key === key) return takenHolesCache.taken
  const pinsByPartId = new Map<string, LocalPinOffset[]>()
  for (const entry of partEntries.values()) {
    if (entry.localPins.length > 0) pinsByPartId.set(entry.partId, entry.localPins)
  }
  const taken = collectTakenHoles({
    parts: props.parts,
    wires: props.wires,
    excludePartIds: new Set(excludeIds),
    localPinsByPartId: pinsByPartId,
  })
  takenHolesCache = { key, taken }
  return taken
}

/** Holes (`"a12"`) the moved parts' legs now share with a wire end or another leg. */
function sharedHolesAfterMove(ids: readonly string[]): string[] {
  const taken = takenHolesExcept(ids)
  if (taken.size === 0) return []
  const moving = new Set(ids)
  const hosts = getPlacedBreadboards().filter((b) => !moving.has(b.id))
  const holes: string[] = []
  for (const id of ids) {
    const entry = partEntries.get(id)
    if (!entry) continue
    const t = readGroupTransform(entry.group)
    for (const c of findTakenHoleContacts({
      part: { id, partId: entry.partId, position: t.position, rotation: t.rotation },
      breadboards: hosts,
      taken,
      localPins: entry.localPins.length > 0 ? entry.localPins : undefined,
    })) {
      holes.push(c.to.pinId)
    }
  }
  return holes
}

function sharedHoleMessage(holes: readonly string[]): string {
  const list = [...new Set(holes)].join(', ')
  return `${holes.length === 1 ? 'Hole' : 'Holes'} ${list} already ${holes.length === 1 ? 'has' : 'have'} a wire or a leg in it. One thing per hole: use another hole in the same row.`
}

/** Put parts back where they started and tell the user why (shared hole). */
function refuseMove(items: readonly { id: string; transform: PartTransform }[], holes: string[]) {
  for (const item of items) {
    const entry = partEntries.get(item.id)
    if (!entry) continue
    const { position: p, rotation: r } = item.transform
    entry.group.position.set(p[0], clampAboveFloor(p[1]), p[2])
    entry.group.quaternion.set(r[0], r[1], r[2], r[3])
  }
  emit('moveRefused', sharedHoleMessage(holes))
}

function readGroupTransform(group: Object3D): PartTransform {
  return {
    position: [
      Math.round(group.position.x * 1_000_000) / 1_000_000,
      clampAboveFloor(group.position.y),
      Math.round(group.position.z * 1_000_000) / 1_000_000,
    ],
    rotation: [
      Math.round(group.quaternion.x * 1_000_000) / 1_000_000,
      Math.round(group.quaternion.y * 1_000_000) / 1_000_000,
      Math.round(group.quaternion.z * 1_000_000) / 1_000_000,
      Math.round(group.quaternion.w * 1_000_000) / 1_000_000,
    ],
    scale: Math.round(group.scale.x * 1_000_000) / 1_000_000,
  }
}

function updateCursor() {
  const el = renderer.domElement
  if (props.placing) {
    el.style.cursor = 'grabbing'
  } else if (props.drawingPathPersonId || props.water?.drawing) {
    el.style.cursor = 'crosshair'
  } else if (activeZoneDrag || activeWaypointDrag) {
    el.style.cursor = 'grabbing'
  } else if (props.activeTool === 'wire' && !props.locked) {
    if (hoveredWirePin) {
      el.style.cursor = isWirePinOccupied(hoveredWirePin.partInstanceId, hoveredWirePin.pinId)
        ? 'not-allowed'
        : 'pointer'
    } else {
      el.style.cursor = 'crosshair'
    }
  } else if (surfaceSlide?.moved || isGizmoDragging) {
    el.style.cursor = 'grabbing'
  } else if (props.activeTool === 'hand') {
    el.style.cursor = 'grab'
  } else if (hoveredPartId && !transformControls?.axis) {
    el.style.cursor = 'pointer'
  } else {
    el.style.cursor = ''
  }
}

function setHoveredPart(id: string | null) {
  if (hoveredPartId === id) return
  const prev = hoveredPartId
  hoveredPartId = id
  if (prev) refreshEntryOutline(partEntries.get(prev))
  if (id) refreshEntryOutline(partEntries.get(id))
  updateCursor()
  emit('hoverChange', id)
}

function clearEntryOutline(entry: PlacedPartEntry) {
  if (entry.outline) {
    entry.group.remove(entry.outline)
    disposeOwnedVisual(entry.outline)
    entry.outline = null
    entry.outlineKind = null
  }
}

function isEntryInSelection(id: string): boolean {
  return id === props.selectedPartId || props.selectedPartIds.includes(id)
}

/** Ids of every selected part (the active one alone when only `selectedPartId` is set). */
function selectionIds(): string[] {
  if (props.selectedPartIds.length > 0) return [...props.selectedPartIds]
  return props.selectedPartId ? [props.selectedPartId] : []
}

function refreshEntryOutline(entry: PlacedPartEntry | undefined) {
  if (!entry) return
  const desired: 'active' | 'selected' | 'hovered' | null = isEntryInSelection(entry.id)
    ? entry.id === props.selectedPartId && props.selectedPartIds.length > 1
      ? 'active'
      : 'selected'
    : entry.id === hoveredPartId && !props.placing
      ? 'hovered'
      : null

  if (entry.outlineKind === desired && entry.outline) return
  clearEntryOutline(entry)
  if (!desired) return

  const color = desired === 'active' ? '#ff8f5a' : desired === 'selected' ? '#e0501f' : '#71717a'
  const opacity = desired === 'hovered' ? 0.65 : 0.95
  const pad = desired === 'active' ? 0.0024 : desired === 'selected' ? 0.0018 : 0.0012
  const outline = createOutlineBox(entry.bounds, color, opacity, pad)
  entry.outline = outline
  entry.outlineKind = desired
  entry.group.add(outline)
}

function rebuildEntryOutline(entry: PlacedPartEntry) {
  clearEntryOutline(entry)
  refreshEntryOutline(entry)
}

function clearEntryOverrideMaterials(entry: PlacedPartEntry) {
  for (const mat of entry.overrideMaterials) mat.dispose()
  entry.overrideMaterials = []
  for (const tex of entry.ownedTextures) tex.dispose()
  entry.ownedTextures = []
}

function resolvePinWorldPosition(partInstanceId: string, pinId: string): Vec3 | null {
  const entry = partEntries.get(partInstanceId)
  if (!entry || !entry.group.visible) return null

  if (isBreadboardPartId(entry.partId)) {
    const grid = getBreadboardGrid(entry.partId)
    const hole = grid?.holes.find((h) => h.holeId === pinId)
    if (!hole) return null
    const t = readGroupTransform(entry.group)
    return breadboardHoleToWorld(
      { id: entry.id, partId: entry.partId, position: t.position, rotation: t.rotation },
      hole,
    )
  }

  if (entry.content && !entry.contentOwned) {
    const pinNode = entry.content.getObjectByName(`pin_${pinId}`)
    if (pinNode) {
      entry.group.updateMatrixWorld(true)
      pinNode.getWorldPosition(tempVec)
      return [tempVec.x, tempVec.y, tempVec.z]
    }
  }

  const fallback = KNOWN_THROUGH_HOLE_PINS[entry.partId]?.find((p) => p.pinId === pinId)
  if (fallback) {
    const t = readGroupTransform(entry.group)
    const yaw = yawRadFromQuat(t.rotation)
    const [rx, rz] = rotateXZ(fallback.x, fallback.z, yaw)
    return [t.position[0] + rx, t.position[1] + Math.max(0, fallback.y), t.position[2] + rz]
  }
  return null
}

function syncPinHighlight() {
  const target = hoveredWirePin
    ? { partInstanceId: hoveredWirePin.partInstanceId, pinId: hoveredWirePin.pinId }
    : props.highlightedPin
  if (!target) {
    pinHighlightMarker.visible = false
    return
  }
  const pos = hoveredWirePin
    ? hoveredWirePin.worldPos
    : resolvePinWorldPosition(target.partInstanceId, target.pinId)
  if (!pos) {
    pinHighlightMarker.visible = false
    return
  }
  const occupied =
    hoveredWirePin !== null &&
    isWirePinOccupied(hoveredWirePin.partInstanceId, hoveredWirePin.pinId)
  setPinHighlightOccupied(pinHighlightMarker, occupied)
  pinHighlightMarker.position.set(pos[0], pos[1], pos[2])
  pinHighlightMarker.visible = true
}

function clearWireMeshes() {
  if (wireBatch) {
    wiresRoot.remove(wireBatch)
    disposeOwnedVisual(wireBatch)
    wireBatch = null
  }
  wireBatchKey = ''
}

function wireEndTypeAt(
  override: WireEndType | undefined,
  pin: { partInstanceId: string; pinId: string },
): WireEndType {
  if (override) return override
  const entry = partEntries.get(pin.partInstanceId)
  return entry ? defaultWireEndType(entry.partId, pin.pinId) : 'male'
}

/** How a wire joins a loose lead or a screw terminal; `undefined` for a Dupont end. */
function wireJointAt(pin: { partInstanceId: string; pinId: string }): WireJoint | undefined {
  const entry = partEntries.get(pin.partInstanceId)
  const kind = entry ? getWireJointKind(entry.partId, pin.pinId) : null
  if (!kind || !entry?.content || entry.contentOwned) return undefined
  const pinNode = entry.content.getObjectByName(`pin_${pin.pinId}`)
  if (!pinNode) return undefined
  entry.group.updateMatrixWorld(true)
  // The model's pin nodes point the way a wire leaves.
  const dir = new Vector3(0, 1, 0).transformDirection(pinNode.matrixWorld)
  return { kind, dir: [dir.x, dir.y, dir.z] }
}

/** Runs for every simulation snapshot too: building wires means new shaders, so skip it when nothing moved. */
function syncWires() {
  const outlined = new Set(props.highlightedWireIds)
  if (props.selectedWireId) outlined.add(props.selectedWireId)
  const items: WireBatchItem[] = []
  for (const wire of props.wires) {
    const start = resolvePinWorldPosition(wire.from.partInstanceId, wire.from.pinId)
    const end = resolvePinWorldPosition(wire.to.partInstanceId, wire.to.pinId)
    if (!start || !end) continue
    items.push({
      id: wire.id,
      start,
      end,
      bends3d: bendDrag?.wireId === wire.id ? bendDrag.bends : wire.bends3d,
      color: wire.color,
      style: wire.style,
      endA: wireEndTypeAt(wire.endA, wire.from),
      endB: wireEndTypeAt(wire.endB, wire.to),
      jointA: wireJointAt(wire.from),
      jointB: wireJointAt(wire.to),
      bendCorner: wire.bendCorner,
    })
  }
  const low = props.graphics.level === 'low'
  const key = items.length === 0 ? '' : JSON.stringify([items, [...outlined], low])
  if (key === wireBatchKey) {
    syncWireHandles()
    return
  }
  clearWireMeshes()
  if (items.length === 0) {
    syncWireHandles()
    return
  }
  wireBatch = createWireBatch({ wires: items, outlinedIds: outlined, low })
  wireBatchKey = key
  wiresRoot.add(wireBatch)
  syncWireHandles()
}

/** Whether the selected wire shows its bend handles (not while running or drawing wires). */
function bendHandlesEnabled(): boolean {
  return (
    !props.locked &&
    !props.placing &&
    props.activeTool !== 'wire' &&
    props.activeTool !== 'hand' &&
    props.selectedWireId !== null
  )
}

/** Round handles on each bend of the selected Bent / Curved wire (Wire Hop-overs v1). */
function syncWireHandles() {
  for (const child of [...wireHandlesRoot.children]) wireHandlesRoot.remove(child)
  if (!bendHandlesEnabled() || !wireBatch) return
  const layout = wireBatch.userData.wireLayout as Map<string, LaidOutWire> | undefined
  const laid = layout?.get(props.selectedWireId!)
  if (!laid) return
  const active = bendDrag ? bendDrag.index : props.selectedWireBendIndex
  laid.handles.forEach((p, index) => {
    const handle = new Mesh(
      bendHandleGeometry,
      index === active ? bendHandleActiveMaterial : bendHandleMaterial,
    )
    handle.position.set(p[0], p[1], p[2])
    handle.renderOrder = 11
    handle.userData.wireBend = { wireId: props.selectedWireId, index }
    const ring = new Mesh(bendHandleRingGeometry, bendHandleRingMaterial)
    ring.position.copy(handle.position)
    ring.renderOrder = 10
    ring.raycast = () => {}
    wireHandlesRoot.add(ring, handle)
  })
}

function raycastWireBendHandle(
  ndcX: number,
  ndcY: number,
): { wireId: string; index: number; point: Vector3 } | null {
  const cam = activeCamera.value
  if (!cam || wireHandlesRoot.children.length === 0) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  for (const hit of raycaster.intersectObjects(wireHandlesRoot.children, false)) {
    const bend = hit.object.userData.wireBend as { wireId: string; index: number } | undefined
    if (bend) return { ...bend, point: hit.object.position.clone() }
  }
  return null
}

function wireBendsOf(wireId: string): Vec3[] {
  return [...(props.wires.find((w) => w.id === wireId)?.bends3d ?? [])].map((b): Vec3 => [
    b[0],
    b[1],
    b[2],
  ])
}

/** Bent wires keep their corners on the breadboard grid, counted from the start pin. */
function snapBend(wireId: string, x: number, z: number): [number, number] {
  const wire = props.wires.find((w) => w.id === wireId)
  if (!wire || wire.style !== 'bent') return [x, z]
  const start = resolvePinWorldPosition(wire.from.partInstanceId, wire.from.pinId)
  if (!start) return [x, z]
  const snap = (v: number, o: number) =>
    o + Math.round((v - o) / BREADBOARD_PITCH_M) * BREADBOARD_PITCH_M
  return [snap(x, start[0]), snap(z, start[2])]
}

function onWindowBendDragMove(event: PointerEvent) {
  const drag = bendDrag
  const cam = activeCamera.value
  const ndc = clientToNdc(event.clientX, event.clientY)
  if (!drag || !cam || !ndc) return
  if (
    !drag.moved &&
    Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY) <
      CLICK_DRAG_THRESHOLD_PX
  ) {
    return
  }
  tempNdc.set(ndc.x, ndc.y)
  raycaster.setFromCamera(tempNdc, cam)
  const pt = new Vector3()
  if (!raycaster.ray.intersectPlane(drag.plane, pt)) return
  const [x, z] = snapBend(drag.wireId, pt.x, pt.z)
  const prev = drag.bends[drag.index]!
  if (drag.moved && Math.abs(prev[0] - x) < 1e-7 && Math.abs(prev[2] - z) < 1e-7) return
  drag.moved = true
  drag.bends[drag.index] = [x, prev[1], z]
  syncWires()
}

function onWindowBendDragUp() {
  window.removeEventListener('pointermove', onWindowBendDragMove)
  window.removeEventListener('pointerup', onWindowBendDragUp)
  window.removeEventListener('pointercancel', onWindowBendDragUp)
  if (controls && !isGizmoDragging) controls.enabled = true
  if (transformControls) transformControls.enabled = true
  const drag = bendDrag
  bendDrag = null
  if (!drag) return
  emit('selectWireBend', drag.index)
  if (drag.moved) emit('wireBendsCommit', drag.wireId, drag.bends)
  updateCursor()
  syncWires()
}

/** Double-click on a Bent / Curved wire adds a bend where you clicked. */
function onCanvasDoubleClick(event: MouseEvent) {
  if (props.locked || props.placing) return
  if (props.activeTool === 'wire' || props.activeTool === 'hand' || props.drawingPathPersonId) {
    return
  }
  const cam = activeCamera.value
  const ndc = clientToNdc(event.clientX, event.clientY)
  if (!cam || !ndc || !wireBatch) return
  tempNdc.set(ndc.x, ndc.y)
  raycaster.setFromCamera(tempNdc, cam)
  let hitId: string | null = null
  let point: Vector3 | null = null
  for (const hit of raycaster.intersectObjects([wireBatch], true)) {
    const id = resolveWireHit(hit)
    if (id) {
      hitId = id
      point = hit.point.clone()
      break
    }
  }
  if (!hitId || !point) return
  const wire = props.wires.find((w) => w.id === hitId)
  if (!wire || wire.style === 'straight') return
  const start = resolvePinWorldPosition(wire.from.partInstanceId, wire.from.pinId)
  const end = resolvePinWorldPosition(wire.to.partInstanceId, wire.to.pinId)
  if (!start || !end) return
  const bends = wireBendsOf(wire.id)
  const [x, z] = snapBend(wire.id, point.x, point.z)
  const bend: Vec3 = [x, point.y, z]
  const index = bendInsertIndex(start, end, bends, bend)
  bends.splice(index, 0, bend)
  emit('selectWire', wire.id)
  emit('wireBendsCommit', wire.id, bends)
  emit('selectWireBend', index)
}

function clearDraftWireVisual() {
  if (draftWireVisual) {
    draftWireRoot.remove(draftWireVisual)
    disposeOwnedVisual(draftWireVisual)
    draftWireVisual = null
  }
}

function syncDraftWireVisual() {
  clearDraftWireVisual()
  const draft = props.draftWire
  if (!draft || props.locked) return
  const start = resolvePinWorldPosition(draft.from.partInstanceId, draft.from.pinId)
  const end = hoveredWirePin?.worldPos ?? draftCursorWorld
  if (!start || !end) return
  draftWireVisual = createDraftWireVisual(start, end, draft.bends3d, draft.color)
  draftWireRoot.add(draftWireVisual)
}

function clearNetPinHighlights() {
  while (netPinsRoot.children.length > 0) {
    const child = netPinsRoot.children[0]!
    netPinsRoot.remove(child)
    if (child instanceof Group) disposeOwnedVisual(child)
  }
}

function clearZonesVisuals() {
  for (const grp of zoneGroups.values()) {
    zonesRoot.remove(grp)
    disposeOwnedVisual(grp)
  }
  zoneGroups.clear()
}

function syncNetwork() {
  for (const child of [...networkRoot.children]) {
    networkRoot.remove(child)
    if (child instanceof Group) disposeOwnedVisual(child)
  }
  if (props.network) networkRoot.add(createNetworkOverlayGroup(props.network))
}

function syncZones() {
  clearZonesVisuals()
  for (const zone of props.zones) {
    if (!zone.selected) continue
    const effectiveZone =
      activeZoneDrag && activeZoneDrag.zoneId === zone.id
        ? { ...zone, min: activeZoneDrag.currentMin, max: activeZoneDrag.currentMax }
        : zone
    const grp = createZoneVisualGroup(effectiveZone)
    zonesRoot.add(grp)
    zoneGroups.set(zone.id, grp)
  }
}

/** Frees a figure. An imported model inside shares its geometry with the cache, so it is kept. */
function removePersonFigure(id: string, fig: Group) {
  const shared = fig.userData.modelContent as Group | undefined
  if (shared) fig.remove(shared)
  peopleRoot.remove(fig)
  disposeOwnedVisual(fig)
  personFigureGroups.delete(id)
}

function clearPeopleVisuals() {
  for (const [id, fig] of [...personFigureGroups]) removePersonFigure(id, fig)
}

/** Load the user's own 3D file into the holder group of a moving object, scaled to its size. */
function loadMovingModel(item: ViewportPersonItem, holder: Group) {
  if (item.kind !== 'model' || !item.modelId || !item.glbBase64 || item.shape?.kind !== 'box')
    return
  const { widthM, heightM, lengthM } = item.shape
  void loadGlbFromBase64(item.modelId, item.glbBase64)
    .then((cached) => {
      if (personFigureGroups.get(item.id) !== holder) return
      const content = instantiateSceneModel(cached, item.id)
      content.traverse((obj) => {
        delete obj.userData.sceneModelId
        delete obj.userData.isSceneModelMesh
        obj.userData.personId = item.id
      })
      const { size, center, min } = cached.bounds
      const longest = Math.max(...size)
      const scale = longest > 0 ? Math.max(widthM, heightM, lengthM) / longest : 1
      const wrapper = new Group()
      wrapper.scale.setScalar(scale)
      wrapper.position.set(-center[0] * scale, -min[1] * scale, -center[2] * scale)
      wrapper.add(content)
      holder.userData.modelContent = wrapper
      holder.add(wrapper)
    })
    .catch(() => {
      // Ignore invalid model decode errors.
    })
}

function syncPeople() {
  const seen = new Set<string>()
  for (const person of props.people) {
    if (!person.visible) continue
    seen.add(person.id)
    let fig = personFigureGroups.get(person.id)
    const key = movingFigureKey(person)
    if (!fig || fig.userData.figureKey !== key) {
      if (fig) removePersonFigure(person.id, fig)
      fig = createMovingFigureGroup(person)
      fig.userData.figureKey = key
      peopleRoot.add(fig)
      personFigureGroups.set(person.id, fig)
      loadMovingModel(person, fig)
      if (person.selected && person.shape?.kind === 'box') {
        const { widthM, heightM, lengthM } = person.shape
        const bounds = boundsFromStandInSize([widthM, heightM, lengthM])
        fig.add(createOutlineBox(bounds, '#e0501f', 0.9, 0.004))
      }
    }
    fig.position.set(person.position[0], person.position[1], person.position[2])
    fig.rotation.set(0, person.yawRad, 0)
    if (person.shape?.kind === 'sphere') {
      rollBallFigure(fig, person.rolledM ?? 0, person.shape.radiusM)
    }
  }
  for (const [id, fig] of [...personFigureGroups]) {
    if (!seen.has(id)) removePersonFigure(id, fig)
  }
}

function clearPersonPathVisuals() {
  for (const grp of personPathGroups.values()) {
    personPathsRoot.remove(grp)
    disposeOwnedVisual(grp)
  }
  personPathGroups.clear()
}

function clearSceneModelOutline(entry: PlacedSceneModelEntry) {
  if (entry.outline) {
    entry.group.remove(entry.outline)
    disposeOwnedVisual(entry.outline)
    entry.outline = null
  }
}

function refreshSceneModelOutline(entry: PlacedSceneModelEntry) {
  clearSceneModelOutline(entry)
  if (entry.id === props.selectedModelId) {
    const outline = createOutlineBox(entry.bounds, '#e0501f', 0.9, 0.004)
    entry.outline = outline
    entry.group.add(outline)
  }
}

function syncSceneModelMounts(entry: PlacedSceneModelEntry, model: ViewportSceneModelItem) {
  while (entry.mountsGroup.children.length > 0) {
    const child = entry.mountsGroup.children[0]!
    entry.mountsGroup.remove(child)
    if (child instanceof Group) disposeOwnedVisual(child)
  }
  const showMounts = Boolean(props.placing) || props.selectedModelId === model.id
  if (!showMounts || !model.mountPoints?.length) return
  for (const mp of model.mountPoints) {
    entry.mountsGroup.add(createMountPointMarker(mp))
  }
}

/** Fires and burnt boxes, and imported models that get darker while they heat and burn. */
function syncFire() {
  fireView.update(props.fire)
  for (const entry of sceneModelEntries.values()) {
    if (entry.content) setModelCharred(entry.content, fireView.modelChar(entry.id))
  }
}

function syncSceneModels(models: readonly ViewportSceneModelItem[]) {
  const seen = new Set<string>()
  for (const model of models) {
    seen.add(model.id)
    const glbKey = `${model.glbBase64.length}:${model.glbBase64.slice(0, 24)}`
    let entry = sceneModelEntries.get(model.id)
    if (!entry) {
      const group = new Group()
      group.name = `scene-model-${model.id}`
      group.userData.sceneModelId = model.id
      const mountsGroup = new Group()
      mountsGroup.name = `scene-model-mounts-${model.id}`
      group.add(mountsGroup)
      entry = {
        id: model.id,
        glbKey,
        locked: model.locked,
        group,
        content: null,
        outline: null,
        mountsGroup,
        bounds: boundsFromStandInSize([1, 1, 1]),
        loadToken: 0,
      }
      sceneModelEntries.set(model.id, entry)
      modelsRoot.add(group)
    }

    entry.locked = model.locked
    entry.group.visible = model.visible
    if (!(isGizmoDragging && gizmoTargetKind === 'model' && gizmoTargetId === model.id)) {
      entry.group.position.set(
        model.position[0],
        clampAboveFloor(model.position[1]),
        model.position[2],
      )
      entry.group.quaternion.set(
        model.rotation[0],
        model.rotation[1],
        model.rotation[2],
        model.rotation[3],
      )
      entry.group.scale.set(model.scale, model.scale, model.scale)
    }

    if (!entry.content || entry.glbKey !== glbKey) {
      entry.glbKey = glbKey
      const token = ++entry.loadToken
      const targetEntry = entry
      const movingPartsSnapshot = model.movingParts ?? []
      void loadGlbFromBase64(model.id, model.glbBase64)
        .then((cached) => {
          if (targetEntry.loadToken !== token || !sceneModelEntries.has(targetEntry.id)) return
          if (targetEntry.content) {
            targetEntry.group.remove(targetEntry.content)
          }
          const clone = instantiateSceneModel(cached, targetEntry.id)
          applyModelMovingParts(clone, movingPartsSnapshot)
          targetEntry.content = clone
          targetEntry.bounds = cached.bounds
          targetEntry.group.add(clone)
          setModelCharred(clone, fireView.modelChar(targetEntry.id))
          refreshSceneModelOutline(targetEntry)
        })
        .catch(() => {
          // Ignore invalid model decode errors.
        })
    } else if (entry.content) {
      applyModelMovingParts(entry.content, model.movingParts ?? [])
    }

    refreshSceneModelOutline(entry)
    syncSceneModelMounts(entry, model)
  }

  for (const [id, entry] of sceneModelEntries) {
    if (seen.has(id)) continue
    entry.loadToken++
    if (transformControls?.object === entry.group) {
      transformControls.detach()
    }
    clearSceneModelOutline(entry)
    while (entry.mountsGroup.children.length > 0) {
      const child = entry.mountsGroup.children[0]!
      entry.mountsGroup.remove(child)
      if (child instanceof Group) disposeOwnedVisual(child)
    }
    modelsRoot.remove(entry.group)
    sceneModelEntries.delete(id)
  }

  syncTransformControls()
}

function raycastUnlockedModels(ndcX: number, ndcY: number): string | null {
  const cam = activeCamera.value
  if (!cam || sceneModelEntries.size === 0) return null
  const targets: Object3D[] = []
  for (const entry of sceneModelEntries.values()) {
    if (!entry.group.visible || entry.locked || !entry.content) continue
    targets.push(entry.content)
  }
  if (targets.length === 0) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const hits = raycaster.intersectObjects(targets, true)
  for (const hit of hits) {
    if (typeof hit.object.userData.sceneModelId === 'string') {
      return hit.object.userData.sceneModelId
    }
  }
  return null
}

function syncPersonPaths() {
  clearPersonPathVisuals()
  for (const person of props.people) {
    if (!person.visible && !person.selected && !person.isDrawingPath) continue
    const effectivePerson =
      activeWaypointDrag && activeWaypointDrag.personId === person.id
        ? {
            ...person,
            waypoints: person.waypoints.map((w, idx) =>
              idx === activeWaypointDrag!.index ? activeWaypointDrag!.currentPoint : w,
            ),
          }
        : person
    const preview = person.isDrawingPath ? pathPreviewCursor : null
    const grp = createPersonPathGroup(effectivePerson, preview)
    personPathsRoot.add(grp)
    personPathGroups.set(person.id, grp)
  }
}

function raycastFloorPoint(ndcX: number, ndcY: number): Vec3 | null {
  const cam = activeCamera.value
  if (!cam) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const hit = new Vector3()
  if (!raycaster.ray.intersectPlane(floorPlane, hit)) return null
  const clampedX = Math.max(-15, Math.min(15, hit.x))
  const clampedZ = Math.max(-15, Math.min(15, hit.z))
  return [Math.round(clampedX * 100) / 100, 0, Math.round(clampedZ * 100) / 100]
}

function raycastZoneHandle(ndcX: number, ndcY: number): ZoneHandleDescriptor | null {
  const cam = activeCamera.value
  if (!cam || zoneGroups.size === 0) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const hits = raycaster.intersectObjects([...zoneGroups.values()], true)
  for (const hit of hits) {
    const desc = hit.object.userData.zoneHandle as ZoneHandleDescriptor | undefined
    if (desc) return desc
  }
  return null
}

function raycastPersonWaypoint(
  ndcX: number,
  ndcY: number,
): { personId: string; index: number } | null {
  const cam = activeCamera.value
  if (!cam || personPathGroups.size === 0) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const hits = raycaster.intersectObjects([...personPathGroups.values()], true)
  for (const hit of hits) {
    const wp = hit.object.userData.personWaypoint as { personId: string; index: number } | undefined
    if (wp) return wp
  }
  return null
}

function raycastPersonFigure(ndcX: number, ndcY: number): string | null {
  const cam = activeCamera.value
  if (!cam || personFigureGroups.size === 0) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const hits = raycaster.intersectObjects([...personFigureGroups.values()], true)
  for (const hit of hits) {
    if (typeof hit.object.userData.personId === 'string') {
      return hit.object.userData.personId
    }
  }
  return null
}

/** The hose or water item under the pointer. A thin hose wins over the tank around it. */
function raycastWater(ndcX: number, ndcY: number): (WaterHit & { point: Vector3 }) | null {
  const cam = activeCamera.value
  if (!cam || !props.water) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  let item: (WaterHit & { point: Vector3 }) | null = null
  for (const hit of raycaster.intersectObjects(waterView.targets(), true)) {
    const { waterHoseId, waterItemId } = hit.object.userData
    if (typeof waterHoseId === 'string') return { kind: 'hose', id: waterHoseId, point: hit.point }
    if (!item && typeof waterItemId === 'string') {
      item = { kind: 'item', id: waterItemId, point: hit.point }
    }
  }
  return item
}

function raycastFire(ndcX: number, ndcY: number): string | null {
  const cam = activeCamera.value
  if (!cam || !props.fire) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const hit = raycaster.intersectObjects(fireView.targets(), true)[0]
  return (hit?.object.userData.fireItemId as string | undefined) ?? null
}

/** Where a pump, probe or HC-SR04 goes when the pointer is on a tank or pot. */
function waterPoseAt(partId: string, ndcX: number, ndcY: number, floor: Vec3): WaterPose | null {
  const items = props.water?.items ?? []
  if (items.length === 0) return null
  const hit = raycastWater(ndcX, ndcY)
  const item = hit?.kind === 'item' ? items.find((i) => i.id === hit.id) : undefined
  if (!item || item.kind === 'tap') return waterDropPose(partId, floor, items)
  // The pointer is on the glass: aim at the bottom behind it, but stay inside the walls.
  const [x, y, z] = item.position
  const plane = new Plane(new Vector3(0, 1, 0), -y)
  const bottom = raycaster.ray.intersectPlane(plane, new Vector3()) ?? hit!.point
  const reachX = Math.max(0, item.widthM / 2 - 0.015)
  const round = item.kind === 'pot' || item.shape === 'round'
  const reachZ = round ? reachX : Math.max(0, item.depthM / 2 - 0.015)
  let dx = bottom.x - x
  let dz = bottom.z - z
  if (round) {
    const shrink = Math.min(1, reachX / Math.max(1e-6, Math.hypot(dx, dz)))
    dx *= shrink
    dz *= shrink
  } else {
    dx = Math.min(reachX, Math.max(-reachX, dx))
    dz = Math.min(reachZ, Math.max(-reachZ, dz))
  }
  const grid = (v: number) => Math.round(v / props.gridSnapM) * props.gridSnapM
  return waterDropPose(partId, [grid(x + dx), y, grid(z + dz)], [item])
}

function startItemDrag(
  event: PointerEvent,
  target: { kind: 'water'; item: WaterItem } | { kind: 'fire'; item: FireItem },
  ndcX: number,
  ndcY: number,
) {
  const { kind, item } = target
  const grab = raycastPlaneY(ndcX, ndcY, item.position[1])
  const items = kind === 'water' ? (props.water?.items ?? []) : []
  itemDrag = {
    ...target,
    startClientX: event.clientX,
    startClientY: event.clientY,
    offsetX: grab ? grab.x - item.position[0] : 0,
    offsetZ: grab ? grab.z - item.position[2] : 0,
    position: [...item.position],
    moved: false,
    parts: [...partEntries.values()].flatMap((entry) => {
      const p = entry.group.position
      const inside = waterContainerAt(items, [p.x, p.y, p.z])?.id === item.id
      return inside ? [{ id: entry.id, start: p.clone() }] : []
    }),
  }
  if (controls) controls.enabled = false
  if (transformControls) transformControls.enabled = false
  window.addEventListener('pointermove', onWindowItemDragMove)
  window.addEventListener('pointerup', onWindowItemDragUp)
  window.addEventListener('pointercancel', onWindowItemDragUp)
}

function raycastPlaneY(ndcX: number, ndcY: number, y: number): Vector3 | null {
  const cam = activeCamera.value
  if (!cam) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  return raycaster.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -y), new Vector3())
}

function selectDragged({ kind, item }: WaterDragState | FireDragState) {
  if (kind === 'water') emit('waterItemSelect', item.id)
  else emit('fireItemSelect', item.id)
}

function onWindowItemDragMove(event: PointerEvent) {
  const drag = itemDrag
  if (!drag) return
  const dist = Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY)
  if (!drag.moved && dist < CLICK_DRAG_THRESHOLD_PX) return
  if (!drag.moved) {
    drag.moved = true
    selectDragged(drag)
    renderer.domElement.style.cursor = 'grabbing'
  }
  const ndc = clientToNdc(event.clientX, event.clientY)
  const at = ndc && raycastPlaneY(ndc.x, ndc.y, drag.item.position[1])
  if (!at || Math.hypot(at.x, at.z) > MAX_FLOOR_REACH_M * 2) return
  const [x, y, z] = snapPlacementPosition(
    [at.x - drag.offsetX, drag.item.position[1], at.z - drag.offsetZ],
    props.gridSnapM,
    event.shiftKey || shiftHeld,
  )
  drag.position = [x, y, z]
  const delta = new Vector3(x, y, z).sub(new Vector3(...drag.item.position))
  ;(drag.kind === 'water' ? waterView : fireView).setDrag(drag.item.id, delta)
  for (const { id, start } of drag.parts) {
    partEntries.get(id)?.group.position.copy(start).add(delta)
  }
  if (drag.parts.length > 0) syncWires()
}

function onWindowItemDragUp() {
  window.removeEventListener('pointermove', onWindowItemDragMove)
  window.removeEventListener('pointerup', onWindowItemDragUp)
  window.removeEventListener('pointercancel', onWindowItemDragUp)
  const drag = itemDrag
  itemDrag = null
  if (controls && !isGizmoDragging) controls.enabled = true
  if (transformControls) transformControls.enabled = true
  updateCursor()
  if (!drag) return
  if (!drag.moved) {
    selectDragged(drag)
    return
  }
  if (drag.kind === 'water') {
    emit('waterItemMove', drag.item.id, drag.position)
    waterView.setDrag(null)
  } else {
    emit('fireItemMove', drag.item.id, drag.position)
    fireView.setDrag(null)
  }
}

/** What a hose would start or end at under the pointer. */
function pickHoseEnd(ndcX: number, ndcY: number): WaterEnd | null {
  const partId = raycastParts(ndcX, ndcY)
  const part = partId ? partEntries.get(partId) : undefined
  const starting = !props.water?.drawing?.from
  const fits = part && (starting ? isHoseSourcePart(part.partId) : isHoseInlinePart(part.partId))
  if (part && fits) return { kind: 'part', id: part.id }
  const water = raycastWater(ndcX, ndcY)
  if (water?.kind === 'item') return { kind: 'item', id: water.id }
  // Another part: the app says why a hose cannot go there.
  if (part) return { kind: 'part', id: part.id }
  const floor = raycastFloorPoint(ndcX, ndcY)
  return floor ? { kind: 'floor', position: floor } : null
}

function onWindowWorldDragMove(event: PointerEvent) {
  const ndc = clientToNdc(event.clientX, event.clientY)
  const cam = activeCamera.value
  if (!ndc || !cam) return

  if (activeZoneDrag) {
    tempNdc.set(ndc.x, ndc.y)
    raycaster.setFromCamera(tempNdc, cam)
    const pt = new Vector3()
    if (raycaster.ray.intersectPlane(activeZoneDrag.dragPlane, pt)) {
      const coord = activeZoneDrag.axis === 0 ? pt.x : activeZoneDrag.axis === 1 ? pt.y : pt.z
      const resized = applyZoneHandleDrag(
        activeZoneDrag.initialMin,
        activeZoneDrag.initialMax,
        activeZoneDrag.axis,
        activeZoneDrag.sign,
        coord,
      )
      activeZoneDrag.currentMin = resized.min
      activeZoneDrag.currentMax = resized.max
      syncZones()
    }
    return
  }

  if (activeWaypointDrag) {
    const floorPt = raycastFloorPoint(ndc.x, ndc.y)
    if (floorPt) {
      activeWaypointDrag.currentPoint = floorPt
      syncPersonPaths()
    }
  }
}

function onWindowWorldDragUp() {
  window.removeEventListener('pointermove', onWindowWorldDragMove)
  window.removeEventListener('pointerup', onWindowWorldDragUp)
  window.removeEventListener('pointercancel', onWindowWorldDragUp)

  if (controls && !isGizmoDragging) controls.enabled = true
  if (transformControls) transformControls.enabled = true

  if (activeZoneDrag) {
    const drag = activeZoneDrag
    activeZoneDrag = null
    updateCursor()
    emit('zoneResizeCommit', drag.zoneId, drag.currentMin, drag.currentMax)
    syncZones()
    return
  }

  if (activeWaypointDrag) {
    const drag = activeWaypointDrag
    activeWaypointDrag = null
    updateCursor()
    emit('personWaypointMove', drag.personId, drag.index, drag.currentPoint)
    syncPersonPaths()
  }
}

function syncNetPinHighlights() {
  clearNetPinHighlights()
  for (const pin of props.highlightedNetPins) {
    const pos = resolvePinWorldPosition(pin.partInstanceId, pin.pinId)
    if (!pos) continue
    const marker = createPinHighlightMarker()
    marker.position.set(pos[0], pos[1], pos[2])
    marker.visible = true
    netPinsRoot.add(marker)
  }
}

function setHoveredWirePin(pick: ViewportPinPick | null) {
  const same =
    hoveredWirePin === null && pick === null
      ? true
      : hoveredWirePin !== null &&
        pick !== null &&
        hoveredWirePin.partInstanceId === pick.partInstanceId &&
        hoveredWirePin.pinId === pick.pinId &&
        Math.abs(hoveredWirePin.screenX - pick.screenX) < 2 &&
        Math.abs(hoveredWirePin.screenY - pick.screenY) < 2
  if (same) return
  hoveredWirePin = pick
  syncPinHighlight()
  syncDraftWireVisual()
  updateCursor()
  emit('pinHover', pick)
}

function pickPinAtPointer(clientX: number, clientY: number): ViewportPinPick | null {
  const cam = activeCamera.value
  if (!cam) return null
  const rect = renderer.domElement.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null

  const relX = clientX - rect.left
  const relY = clientY - rect.top
  const ndcX = (relX / rect.width) * 2 - 1
  const ndcY = -(relY / rect.height) * 2 + 1

  // Magnet range is measured on screen (about 12 px); Alt turns snapping off (7.12).
  const MAX_SCREEN_PX = pinPickRadiusPx(altHeld)
  let best: (ViewportPinPick & { score: number }) | null = null
  const proj = new Vector3()

  // 1. Check exact breadboard hole under raycasted breadboard surface
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const bbTargets: Object3D[] = []
  for (const entry of partEntries.values()) {
    if (!entry.group.visible || !entry.content || !isBreadboardPartId(entry.partId)) continue
    bbTargets.push(entry.content)
  }
  if (bbTargets.length > 0) {
    const hits = raycaster.intersectObjects(bbTargets, true)
    for (const hit of hits) {
      let cur: Object3D | null = hit.object
      let bbId: string | null = null
      while (cur) {
        if (typeof cur.userData.partInstanceId === 'string') {
          bbId = cur.userData.partInstanceId
          break
        }
        cur = cur.parent
      }
      if (!bbId) continue
      const entry = partEntries.get(bbId)
      if (!entry) continue
      const grid = getBreadboardGrid(entry.partId)
      if (!grid) continue
      const t = readGroupTransform(entry.group)
      const bbYaw = yawRadFromQuat(t.rotation)
      const [lx, lz] = rotateXZ(hit.point.x - t.position[0], hit.point.z - t.position[2], -bbYaw)
      const hole = findNearestHoleLocal(grid, lx, lz, 0.0024)
      if (hole) {
        const worldPos = breadboardHoleToWorld(
          { id: entry.id, partId: entry.partId, position: t.position, rotation: t.rotation },
          hole,
        )
        proj.set(worldPos[0], worldPos[1], worldPos[2]).project(cam)
        const sx = ((proj.x + 1) / 2) * rect.width
        const sy = ((-proj.y + 1) / 2) * rect.height
        const distPx = Math.hypot(sx - relX, sy - relY)
        if (distPx <= MAX_SCREEN_PX) {
          best = {
            partInstanceId: entry.id,
            pinId: hole.holeId,
            worldPos,
            screenX: sx,
            screenY: sy,
            score: distPx,
          }
        }
      }
      break
    }
  }

  // 2. Check all non-breadboard part `pin_*` nodes in screen space
  for (const entry of partEntries.values()) {
    if (!entry.group.visible || isBreadboardPartId(entry.partId)) continue
    if (!entry.content || entry.contentOwned) continue
    entry.group.updateMatrixWorld(true)
    for (const lp of entry.localPins) {
      const pinNode = entry.content.getObjectByName(`pin_${lp.pinId}`)
      if (!pinNode) continue
      pinNode.getWorldPosition(proj)
      const worldPos: Vec3 = [proj.x, proj.y, proj.z]
      proj.project(cam)
      if (proj.z < -1 || proj.z > 1) continue
      const sx = ((proj.x + 1) / 2) * rect.width
      const sy = ((-proj.y + 1) / 2) * rect.height
      const distPx = Math.hypot(sx - relX, sy - relY)
      if (distPx <= MAX_SCREEN_PX && (!best || distPx < best.score - 1.5)) {
        best = {
          partInstanceId: entry.id,
          pinId: lp.pinId,
          worldPos,
          screenX: sx,
          screenY: sy,
          score: distPx,
        }
      }
    }
  }

  if (!best) return null
  return {
    partInstanceId: best.partInstanceId,
    pinId: best.pinId,
    worldPos: best.worldPos,
    screenX: best.screenX,
    screenY: best.screenY,
  }
}

function raycastWires(ndcX: number, ndcY: number): string | null {
  const cam = activeCamera.value
  if (!cam || !wireBatch) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)
  const targets = [wireBatch]
  const hits = raycaster.intersectObjects(targets, true)
  for (const hit of hits) {
    const id = resolveWireHit(hit)
    if (id) return id
  }
  return null
}

/** Apply the 7-segment, LCD, solenoid and motor states of a part to its model. */
function applyLiveStates(entry: PlacedPartEntry, content: Group): void {
  if (entry.seg7State) applySeg7Display(content, entry.seg7State, entry.overrideMaterials)
  if (entry.lcdState) {
    applyLcdScreen(content, entry.lcdState, entry.overrideMaterials, entry.ownedTextures)
  }
  if (entry.solenoidState) applySolenoidLatch(content, entry.solenoidState.position)
  if (entry.partId === FLOAT_SWITCH_PART_ID) applyFloatLevel(content, entry.floatUp)
  if (entry.motorState) applyMotorAngle(content, entry.motorAngle, entry.motorState.speed)
  if (entry.rgbState) applyRgbLed(content, entry.rgbState, entry.overrideMaterials)
}

/** Advance every spinning part's rotor by `dtS` seconds at its current speed. */
let animClockS = 0
function spinMotors(dtS: number): void {
  if (dtS <= 0) return
  animClockS += dtS
  for (const entry of partEntries.values()) {
    if (!entry.content || entry.contentOwned) continue
    if (entry.buzzerState) applySoundRings(entry.content, entry.buzzerState, animClockS)
    const speed = entry.motorState?.speed ?? 0
    if (speed === 0) continue
    entry.motorAngle = (entry.motorAngle + speed * MOTOR_FULL_SPEED_RAD_PER_S * dtS) % (Math.PI * 2)
    applyMotorAngle(entry.content, entry.motorAngle, speed)
  }
}

function setEntryContent(
  entry: PlacedPartEntry,
  content: Group,
  owned: boolean,
  bounds: ModelBounds,
) {
  if (entry.content) {
    entry.group.remove(entry.content)
    if (entry.contentOwned) {
      disposeOwnedVisual(entry.content)
    }
  }
  clearEntryOverrideMaterials(entry)
  entry.content = content
  entry.contentOwned = owned
  entry.localPins = owned ? [] : extractLocalPinsFromGroup(content)
  entry.bounds = bounds
  if (!owned && entry.ledColor) {
    applyLedLensTint(content, entry.ledColor, entry.overrideMaterials)
  }
  if (!owned && entry.ledBrightness > 0) {
    applyLedGlow(content, entry.ledColor, entry.ledBrightness, entry.overrideMaterials)
  }
  if (!owned && entry.boardLeds) {
    applyBoardLedStates(content, entry.boardLeds, entry.overrideMaterials)
  }
  if (!owned && entry.servoAngleDeg !== undefined) {
    applyServoAngle(content, entry.servoAngleDeg)
  }
  if (!owned && entry.relayState) {
    applyRelayVisual(content, entry.relayState, entry.overrideMaterials)
  }
  if (!owned && entry.oledState) {
    applyOledScreen(content, entry.oledState, entry.overrideMaterials, entry.ownedTextures)
  }
  if (!owned && entry.neoPixelState) {
    applyNeoPixelColors(content, entry.neoPixelState, entry.overrideMaterials)
  }
  if (!owned) applyLiveStates(entry, content)

  if (!owned && isButtonPartId(entry.controlPartId)) {
    applyButtonCapState(content, entry.pressed)
  }
  if (!owned && isPotPartId(entry.controlPartId)) {
    applyPotKnobState(content, entry.potRatio)
  }
  if (!owned && isSwitchPartId(entry.controlPartId)) {
    applySwitchLeverState(content, entry.controlPartId, entry.switchPosition)
  }
  if (!owned) {
    applyKnobs(content, entry.knobs)
    applyPressedControls(content, entry.controls, entry.pressedControls)
  }
  if (!owned && isDipSwitchPartId(entry.controlPartId)) {
    applyDipSwitchState(content, entry.dipState)
  }
  if (!owned && isKeypadPartId(entry.controlPartId)) {
    applyKeypadState(content, entry.pressedKeypadKeys)
  }
  if (!owned && isTouchPartId(entry.controlPartId)) {
    applyTouchSensorState(content, entry.touchLit, entry.overrideMaterials)
  }
  if (!owned && isIrRemotePartId(entry.controlPartId)) {
    applyIrRemoteState(content, entry.pressedIrKey)
  }
  if (!owned && entry.benchSupply) {
    applyBenchSupplyVisual(content, entry.benchSupply, entry.overrideMaterials, entry.ownedTextures)
  }
  entry.group.add(content)
  rebuildEntryOutline(entry)
  syncPinHighlight()
  syncWires()
  syncNetPinHighlights()
}

function loadEntryModel(entry: PlacedPartEntry) {
  const token = ++entry.loadToken
  const fallbackSize = estimateStandInSize(entry.partId, entry.category)
  const fallbackBounds = boundsFromStandInSize(fallbackSize)

  if (!entry.modelUrl) {
    setEntryContent(entry, createErrorStandIn(fallbackSize, entry.id), true, fallbackBounds)
    emit('modelError', {
      partInstanceId: entry.id,
      partId: entry.partId,
      partName: entry.name,
      message: `Model for ${entry.name} could not load`,
    })
    return
  }

  setEntryContent(entry, createLoadingStandIn(fallbackSize, entry.id), true, fallbackBounds)

  loadPartModel(entry.modelUrl)
    .then((cached) => {
      if (entry.loadToken !== token || !partEntries.has(entry.id)) return
      const clone = instantiatePartModel(cached, entry.id)
      setEntryContent(entry, clone, false, cached.bounds)
    })
    .catch(() => {
      if (entry.loadToken !== token || !partEntries.has(entry.id)) return
      setEntryContent(entry, createErrorStandIn(fallbackSize, entry.id), true, fallbackBounds)
      emit('modelError', {
        partInstanceId: entry.id,
        partId: entry.partId,
        partName: entry.name,
        message: `Model for ${entry.name} could not load`,
      })
    })
}

function syncPlacedParts(parts: readonly ViewportPartItem[]) {
  const wanted = new Map(parts.map((part) => [part.id, part.partId]))
  // Another project can use the same id for another part (every template has a `bb-1`): that is a
  // new part. Reusing the entry would keep the old part's holes and leave the wires beside it.
  for (const [id, entry] of partEntries) {
    if (wanted.get(id) === entry.partId) continue
    entry.loadToken++
    if (transformControls?.object === entry.group) {
      transformControls.detach()
    }
    if (hoveredPartId === id) {
      hoveredPartId = null
      emit('hoverChange', null)
    }
    clearEntryOutline(entry)
    clearEntryOverrideMaterials(entry)
    if (entry.content && entry.contentOwned) {
      disposeOwnedVisual(entry.content)
    }
    partsRoot.remove(entry.group)
    partEntries.delete(id)
  }

  for (const part of parts) {
    let entry = partEntries.get(part.id)
    if (!entry) {
      const group = new Group()
      group.name = `part-${part.id}`
      group.userData.partInstanceId = part.id
      entry = {
        id: part.id,
        partId: part.partId,
        name: part.name,
        category: part.category,
        modelUrl: part.modelUrl,
        ledColor: part.ledColor,
        ledBrightness: part.ledBrightness ?? 0,
        boardLeds: part.boardLeds,
        servoAngleDeg: part.servoAngleDeg,
        relayState: part.relayState,
        oledState: part.oledState,
        seg7State: part.seg7State,
        lcdState: part.lcdState,
        motorState: part.motorState,
        rgbState: part.rgbState,
        buzzerState: part.buzzerState,
        motorAngle: 0,
        solenoidState: part.solenoidState,
        floatUp: part.floatUp,
        neoPixelState: part.neoPixelState,
        pressed: part.pressed ?? false,
        potRatio: part.potRatio ?? 0.5,
        switchPosition: part.switchPosition ?? 0,
        dipState: part.dipState ?? [false, false, false, false],
        pressedKeypadKeys: part.pressedKeypadKeys ?? [],
        touchLit: part.touchLit ?? false,
        pressedIrKey: part.pressedIrKey ?? null,
        controlPartId: part.controlPartId ?? part.partId,
        controls: part.controls ?? [],
        pressedControls: part.pressedControls ?? [],
        knobs: part.knobs ?? [],
        benchSupply: part.benchSupply,
        group,
        content: null,
        contentOwned: false,
        localPins: [],
        overrideMaterials: [],
        ownedTextures: [],
        bounds: boundsFromStandInSize(estimateStandInSize(part.partId, part.category)),
        outline: null,
        outlineKind: null,
        loadToken: 0,
      }
      partEntries.set(part.id, entry)
      partsRoot.add(group)
      group.position.set(part.position[0], clampAboveFloor(part.position[1]), part.position[2])
      group.quaternion.set(part.rotation[0], part.rotation[1], part.rotation[2], part.rotation[3])
      group.scale.set(part.scale, part.scale, part.scale)
      group.visible = part.visible
      if (
        pendingSeatSlide &&
        performance.now() - pendingSeatSlide.atMs < 2000 &&
        Math.hypot(
          pendingSeatSlide.position[0] - part.position[0],
          pendingSeatSlide.position[2] - part.position[2],
        ) < 0.002
      ) {
        pendingSeatSlide = null
        startSeatSlides([part.id])
      }
      loadEntryModel(entry)
    } else {
      entry.name = part.name
      entry.group.visible = part.visible
      const isActiveDragTarget =
        (isGizmoDragging && gizmoTargetId === part.id) ||
        (groupDrag?.items.some((item) => item.id === part.id) ?? false) ||
        (surfaceSlide !== null &&
          (surfaceSlide.partId === part.id ||
            (surfaceSlide.group?.some((item) => item.id === part.id) ?? false)))
      if (!isActiveDragTarget) {
        entry.group.position.set(
          part.position[0],
          clampAboveFloor(part.position[1]),
          part.position[2],
        )
        entry.group.quaternion.set(
          part.rotation[0],
          part.rotation[1],
          part.rotation[2],
          part.rotation[3],
        )
        entry.group.scale.set(part.scale, part.scale, part.scale)
      }
      if (entry.modelUrl !== part.modelUrl) {
        entry.modelUrl = part.modelUrl
        entry.ledColor = part.ledColor
        entry.ledBrightness = part.ledBrightness ?? 0
        entry.boardLeds = part.boardLeds
        entry.servoAngleDeg = part.servoAngleDeg
        entry.relayState = part.relayState
        entry.oledState = part.oledState
        entry.seg7State = part.seg7State
        entry.lcdState = part.lcdState
        entry.motorState = part.motorState
        entry.solenoidState = part.solenoidState
        entry.neoPixelState = part.neoPixelState
        entry.benchSupply = part.benchSupply
        loadEntryModel(entry)
      } else {
        const nextBrightness = part.ledBrightness ?? 0
        if (entry.ledColor !== part.ledColor) {
          entry.ledColor = part.ledColor
          if (entry.content && !entry.contentOwned && entry.ledColor) {
            applyLedLensTint(entry.content, entry.ledColor, entry.overrideMaterials)
          }
          if (entry.content && !entry.contentOwned && nextBrightness > 0) {
            applyLedGlow(entry.content, entry.ledColor, nextBrightness, entry.overrideMaterials)
          }
        }
        if (entry.ledBrightness !== nextBrightness) {
          entry.ledBrightness = nextBrightness
          if (entry.content && !entry.contentOwned) {
            applyLedGlow(entry.content, entry.ledColor, nextBrightness, entry.overrideMaterials)
          }
        }
        const prevB = entry.boardLeds
        const nextB = part.boardLeds
        if (
          prevB?.power !== nextB?.power ||
          prevB?.l13 !== nextB?.l13 ||
          prevB?.tx !== nextB?.tx ||
          prevB?.rx !== nextB?.rx
        ) {
          entry.boardLeds = nextB
          if (entry.content && !entry.contentOwned) {
            applyBoardLedStates(entry.content, nextB, entry.overrideMaterials)
          }
        }
        if (entry.servoAngleDeg !== part.servoAngleDeg) {
          entry.servoAngleDeg = part.servoAngleDeg
          if (entry.content && !entry.contentOwned) {
            applyServoAngle(entry.content, part.servoAngleDeg)
          }
        }
        if (
          entry.relayState?.powered !== part.relayState?.powered ||
          entry.relayState?.energized !== part.relayState?.energized ||
          (entry.relayState?.channels ?? []).join() !== (part.relayState?.channels ?? []).join()
        ) {
          entry.relayState = part.relayState
          if (entry.content && !entry.contentOwned) {
            applyRelayVisual(entry.content, part.relayState, entry.overrideMaterials)
          }
        }
        if (entry.oledState !== part.oledState) {
          entry.oledState = part.oledState
          if (entry.content && !entry.contentOwned) {
            applyOledScreen(
              entry.content,
              part.oledState,
              entry.overrideMaterials,
              entry.ownedTextures,
            )
          }
        }
        if (
          entry.seg7State !== part.seg7State ||
          entry.lcdState !== part.lcdState ||
          entry.solenoidState !== part.solenoidState ||
          entry.floatUp !== part.floatUp
        ) {
          entry.seg7State = part.seg7State
          entry.lcdState = part.lcdState
          entry.solenoidState = part.solenoidState
          entry.floatUp = part.floatUp
          if (entry.content && !entry.contentOwned) applyLiveStates(entry, entry.content)
        }
        entry.motorState = part.motorState
        if (entry.buzzerState && !part.buzzerState && entry.content && !entry.contentOwned) {
          applySoundRings(entry.content, undefined, 0) // the run ended: hide the rings
        }
        entry.buzzerState = part.buzzerState
        if (
          entry.rgbState?.r !== part.rgbState?.r ||
          entry.rgbState?.g !== part.rgbState?.g ||
          entry.rgbState?.b !== part.rgbState?.b
        ) {
          entry.rgbState = part.rgbState
          if (entry.content && !entry.contentOwned) {
            applyRgbLed(entry.content, part.rgbState, entry.overrideMaterials)
          }
        }
        if (entry.neoPixelState !== part.neoPixelState) {
          entry.neoPixelState = part.neoPixelState
          if (entry.content && !entry.contentOwned) {
            applyNeoPixelColors(entry.content, part.neoPixelState, entry.overrideMaterials)
          }
        }

        const nextPressed = part.pressed ?? false
        if (entry.pressed !== nextPressed) {
          entry.pressed = nextPressed
          if (entry.content && !entry.contentOwned && isButtonPartId(entry.controlPartId)) {
            applyButtonCapState(entry.content, nextPressed)
          }
        }
        if (!benchSupplyStatesEqual(entry.benchSupply, part.benchSupply)) {
          entry.benchSupply = part.benchSupply
          if (entry.content && !entry.contentOwned) {
            applyBenchSupplyVisual(
              entry.content,
              part.benchSupply,
              entry.overrideMaterials,
              entry.ownedTextures,
            )
          }
        }
        const nextPot = part.potRatio ?? 0.5
        if (Math.abs(entry.potRatio - nextPot) > 1e-4) {
          entry.potRatio = nextPot
          if (entry.content && !entry.contentOwned && isPotPartId(entry.controlPartId)) {
            applyPotKnobState(entry.content, nextPot)
          }
        }
        const nextSwitch: 0 | 1 = part.switchPosition ?? 0
        if (entry.switchPosition !== nextSwitch) {
          entry.switchPosition = nextSwitch
          if (entry.content && !entry.contentOwned && isSwitchPartId(entry.controlPartId)) {
            applySwitchLeverState(entry.content, entry.controlPartId, nextSwitch)
          }
        }
        const nextDip = part.dipState ?? [false, false, false, false]
        if (
          entry.dipState.length !== nextDip.length ||
          entry.dipState.some((v, idx) => v !== nextDip[idx])
        ) {
          entry.dipState = [...nextDip]
          if (entry.content && !entry.contentOwned && isDipSwitchPartId(entry.controlPartId)) {
            applyDipSwitchState(entry.content, entry.dipState)
          }
        }
        const nextKeys = part.pressedKeypadKeys ?? []
        if (
          entry.pressedKeypadKeys.length !== nextKeys.length ||
          entry.pressedKeypadKeys.some((v, idx) => v !== nextKeys[idx])
        ) {
          entry.pressedKeypadKeys = [...nextKeys]
          if (entry.content && !entry.contentOwned && isKeypadPartId(entry.controlPartId)) {
            applyKeypadState(entry.content, entry.pressedKeypadKeys)
          }
        }
        const nextTouchLit = part.touchLit ?? false
        if (entry.touchLit !== nextTouchLit) {
          entry.touchLit = nextTouchLit
          if (entry.content && !entry.contentOwned && isTouchPartId(entry.controlPartId)) {
            applyTouchSensorState(entry.content, nextTouchLit, entry.overrideMaterials)
          }
        }
        entry.controlPartId = part.controlPartId ?? part.partId
        entry.controls = part.controls ?? []
        const nextKnobs = part.knobs ?? []
        if (!knobsEqual(entry.knobs, nextKnobs)) {
          entry.knobs = nextKnobs
          if (entry.content && !entry.contentOwned) applyKnobs(entry.content, nextKnobs)
        }
        const nextControls = part.pressedControls ?? []
        if (entry.pressedControls.join('|') !== nextControls.join('|')) {
          entry.pressedControls = [...nextControls]
          if (entry.content && !entry.contentOwned) {
            applyPressedControls(entry.content, entry.controls, nextControls)
          }
        }
        const nextIrKey = part.pressedIrKey ?? null
        if (entry.pressedIrKey !== nextIrKey) {
          entry.pressedIrKey = nextIrKey
          if (entry.content && !entry.contentOwned && isIrRemotePartId(entry.controlPartId)) {
            applyIrRemoteState(entry.content, nextIrKey)
          }
        }
      }
    }
  }

  syncTransformControls()
  syncPinHighlight()
  syncWires()
  syncNetPinHighlights()
}

function clearGhostVisuals() {
  if (ghostContent) {
    ghostRoot.remove(ghostContent)
    if (ghostContentOwned) {
      disposeOwnedVisual(ghostContent)
    }
    ghostContent = null
    ghostContentOwned = false
  }
  for (const mat of ghostClonedMaterials) mat.dispose()
  ghostClonedMaterials = []
  if (ghostOutline) {
    ghostRoot.remove(ghostOutline)
    disposeOwnedVisual(ghostOutline)
    ghostOutline = null
  }
  if (ghostFootprint) {
    ghostRoot.remove(ghostFootprint)
    disposeOwnedVisual(ghostFootprint)
    ghostFootprint = null
  }
}

function setGhostVisuals(
  content: Group,
  owned: boolean,
  clonedMaterials: Material[],
  bounds: ModelBounds,
) {
  clearGhostVisuals()
  ghostContent = content
  ghostContentOwned = owned
  ghostLocalPins = owned ? [] : extractLocalPinsFromGroup(content)
  ghostClonedMaterials = clonedMaterials
  ghostRoot.add(content)

  ghostOutline = createOutlineBox(bounds, '#e0501f', 0.75, 0.0014)
  ghostRoot.add(ghostOutline)

  ghostFootprint = createLandingFootprint(bounds, 0.002)
  ghostRoot.add(ghostFootprint)
}

// ---- Mounting expansion boards (9.17) --------------------------------------------------------

/** Ids of boards mounted on a host: they are never moved on their own. */
function mountedIdSet(): Set<string> {
  return new Set(props.mountLinks.map((l) => l.id))
}

function movableIds(ids: readonly string[]): string[] {
  const mounted = mountedIdSet()
  return ids.filter((id) => !mounted.has(id))
}

interface MountFollower {
  entry: PlacedPartEntry
  root: PlacedPartEntry
  /** Pose of the board relative to the dragged root, kept while the drag runs. */
  rel: Matrix4
}
let mountFollowers: MountFollower[] = []
const followMatrix = new Matrix4()

/** Remember where every board mounted (directly or stacked) on the dragged parts sits on them. */
function captureMountFollowers(rootIds: readonly string[]) {
  mountFollowers = []
  if (props.mountLinks.length === 0) return
  const roots = new Set(rootIds)
  for (const rootId of rootIds) {
    const root = partEntries.get(rootId)
    if (!root) continue
    root.group.updateMatrix()
    const inverse = root.group.matrix.clone().invert()
    const queue = [rootId]
    const seen = new Set(queue)
    while (queue.length > 0) {
      const current = queue.shift()!
      for (const link of props.mountLinks) {
        if (link.hostId !== current || seen.has(link.id)) continue
        seen.add(link.id)
        queue.push(link.id)
        const entry = partEntries.get(link.id)
        if (!entry || roots.has(link.id)) continue
        entry.group.updateMatrix()
        mountFollowers.push({ entry, root, rel: inverse.clone().multiply(entry.group.matrix) })
      }
    }
  }
}

/** Carry the mounted boards along with their host (call after the host moved). */
function updateMountFollowers() {
  for (const f of mountFollowers) {
    f.root.group.updateMatrix()
    followMatrix.multiplyMatrices(f.root.group.matrix, f.rel)
    followMatrix.decompose(f.entry.group.position, f.entry.group.quaternion, f.entry.group.scale)
  }
}

let mountOutline: { hostId: string; state: string; line: LineSegments } | null = null
let lastMountHitKey = ''

function clearMountHighlight() {
  if (!mountOutline) return
  partEntries.get(mountOutline.hostId)?.group.remove(mountOutline.line)
  disposeOwnedVisual(mountOutline.line)
  mountOutline = null
}

/** Orange outline on a host the board fits, red on one it does not. */
function setMountHighlight(target: ViewportMountTarget) {
  if (mountOutline?.hostId === target.hostId && mountOutline.state === target.state) return
  clearMountHighlight()
  const entry = partEntries.get(target.hostId)
  if (!entry) return
  const line = createOutlineBox(
    entry.bounds,
    target.state === 'fits' ? '#ff8a1f' : '#ef4444',
    1,
    0.003,
  )
  entry.group.add(line)
  mountOutline = { hostId: target.hostId, state: target.state, line }
}

function publishMountHit(hit: ViewportMountHit | null) {
  const key = hit ? `${hit.hostId}|${hit.state}` : ''
  if (key === lastMountHitKey) return
  lastMountHitKey = key
  emit('placingMountChange', hit)
}

function clearMountState() {
  clearMountHighlight()
  publishMountHit(null)
}

/**
 * The ghost of an expansion board over a host (9.17): snaps onto the header it fits, or marks the
 * host red and stays beside it. Returns true when the pointer is over a mount target.
 */
function updateMountGhost(ndcX: number, ndcY: number): boolean {
  if (props.mountTargets.length === 0) {
    clearMountState()
    return false
  }
  const hostId = raycastParts(ndcX, ndcY)
  const target = hostId ? props.mountTargets.find((t) => t.hostId === hostId) : undefined
  if (!target) {
    clearMountState()
    return false
  }
  setMountHighlight(target)
  publishMountHit({
    hostId: target.hostId,
    state: target.state,
    header: target.header,
    tip: target.tip,
  })
  publishSnapPreview(null)
  showSnapHoleGlow(null)
  pendingSeatSlide = null
  if (target.state === 'fits') {
    const { position, rotation, scale } = target.pose
    ghostRoot.position.set(position[0], position[1], position[2])
    ghostRoot.quaternion.set(rotation[0], rotation[1], rotation[2], rotation[3])
    ghostRoot.scale.setScalar(scale)
    emit('placingPoseChange', { position, yawRad: yawRadFromQuat(rotation) })
  } else {
    ghostRoot.position.set(
      target.besidePosition[0],
      target.besidePosition[1],
      target.besidePosition[2],
    )
    ghostRoot.rotation.set(0, target.besideYawRad, 0)
    ghostRoot.scale.setScalar(1)
    emit('placingPoseChange', { position: target.besidePosition, yawRad: target.besideYawRad })
  }
  if (ghostFootprint) ghostFootprint.visible = target.state !== 'fits'
  ghostRoot.visible = true
  return true
}

function syncGhostModel(spec: ViewportPlacingSpec | null) {
  if (!spec) {
    lastGhostKey = ''
    ghostLoadToken++
    ghostRoot.visible = false
    clearGhostVisuals()
    clearMountState()
    emit('placingPoseChange', null)
    updateCursor()
    return
  }

  const key = `${spec.partId}|${spec.modelUrl ?? ''}`
  if (key === lastGhostKey) return
  lastGhostKey = key

  const token = ++ghostLoadToken
  const fallbackSize = estimateStandInSize(spec.partId, spec.category)
  const fallbackBounds = boundsFromStandInSize(fallbackSize)
  setGhostVisuals(createLoadingStandIn(fallbackSize), true, [], fallbackBounds)

  if (!spec.modelUrl) return
  loadPartModel(spec.modelUrl)
    .then((cached) => {
      if (token !== ghostLoadToken || !props.placing) return
      const { group, clonedMaterials } = instantiateGhostModel(cached)
      setGhostVisuals(group, false, clonedMaterials, cached.bounds)
    })
    .catch(() => {
      // Stand-in box stays visible for the ghost if GLB cannot be loaded.
    })
}

function raycastParts(ndcX: number, ndcY: number, excludePartId?: string): string | null {
  const cam = activeCamera.value
  if (!cam) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)

  const targets: Object3D[] = []
  for (const entry of partEntries.values()) {
    if (!entry.group.visible || entry.id === excludePartId) continue
    if (entry.content) targets.push(entry.content)
  }
  if (targets.length === 0) return null

  const hits = raycaster.intersectObjects(targets, true)
  for (const hit of hits) {
    let cur: Object3D | null = hit.object
    while (cur) {
      if (typeof cur.userData.partInstanceId === 'string') {
        return cur.userData.partInstanceId
      }
      cur = cur.parent
    }
  }
  return null
}

function raycastSurface(ndcX: number, ndcY: number, excludePartId?: string): Vec3 | null {
  const cam = activeCamera.value
  if (!cam) return null
  tempNdc.set(ndcX, ndcY)
  raycaster.setFromCamera(tempNdc, cam)

  const targets: Object3D[] = []
  for (const entry of partEntries.values()) {
    if (!entry.group.visible || entry.id === excludePartId) continue
    if (entry.content) targets.push(entry.content)
  }
  for (const modelEntry of sceneModelEntries.values()) {
    if (!modelEntry.group.visible || !modelEntry.content) continue
    targets.push(modelEntry.content)
  }

  if (targets.length > 0) {
    const hits = raycaster.intersectObjects(targets, true)
    const candidates: SurfaceHitCandidate[] = []
    for (const hit of hits) {
      if (!hit.object.userData.isPartMesh && !hit.object.userData.isSceneModelMesh) continue
      let normalY = 1
      if (hit.face) {
        tempNormalMatrix.getNormalMatrix(hit.object.matrixWorld)
        tempNormal.copy(hit.face.normal).applyMatrix3(tempNormalMatrix).normalize()
        normalY = tempNormal.y
      }
      candidates.push({
        point: [hit.point.x, hit.point.y, hit.point.z],
        normalY,
      })
    }
    const surfaceHit = pickSurfaceHit(candidates)
    if (surfaceHit) return surfaceHit
  }

  // Fallback to mathematical floor plane (y = 0)
  const floorHit = raycaster.ray.intersectPlane(floorPlane, tempVec)
  if (!floorHit) return null
  if (Math.hypot(floorHit.x, floorHit.z) > MAX_FLOOR_REACH_M) {
    const scale = MAX_FLOOR_REACH_M / Math.hypot(floorHit.x, floorHit.z)
    return [floorHit.x * scale, 0, floorHit.z * scale]
  }
  return [floorHit.x, 0, floorHit.z]
}

function clientToNdc(clientX: number, clientY: number): { x: number; y: number } | null {
  const rect = renderer.domElement.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  return {
    x: ((clientX - rect.left) / rect.width) * 2 - 1,
    y: -((clientY - rect.top) / rect.height) * 2 + 1,
  }
}

/** Magnet radius (about 12 screen pixels) at a world point, for the breadboard snap search. */
function magnetRadiusAt(point: Vec3): number {
  const cam = activeCamera.value as PerspectiveCamera | null
  if (!cam || !('fov' in cam)) return magnetRadiusM(1, 50, 0)
  const rect = renderer.domElement.getBoundingClientRect()
  const d = Math.hypot(
    cam.position.x - point[0],
    cam.position.y - point[1],
    cam.position.z - point[2],
  )
  return magnetRadiusM(d, cam.fov, rect.height)
}

// Green/amber glow on the holes a snap will fill, and the 120 ms slide-in on release (7.12).
const holeGlowRoot = new Group()
holeGlowRoot.name = 'cirku-snap-hole-glow'
const holeGlowGeometry = new CircleGeometry(0.00115, 16).rotateX(-Math.PI / 2)
const holeGlowMaterials = {
  ok: new MeshBasicMaterial({
    color: 0x22c55e,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
  }),
  warn: new MeshBasicMaterial({
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.85,
    depthTest: false,
  }),
}

function showSnapHoleGlow(explained: ReturnType<typeof explainBreadboardSnap>, excludeId?: string) {
  const positions = explained?.match
    ? snapHoleWorldPositions(explained.match, getPlacedBreadboards(excludeId))
    : []
  const material = explained?.state === 'ok' ? holeGlowMaterials.ok : holeGlowMaterials.warn
  while (holeGlowRoot.children.length < positions.length) {
    const disc = new Mesh(holeGlowGeometry, material)
    disc.renderOrder = 20
    holeGlowRoot.add(disc)
  }
  holeGlowRoot.children.forEach((child, i) => {
    const at = positions[i]
    child.visible = !!at
    if (at) {
      child.position.set(at[0], at[1] + 0.0003, at[2])
      ;(child as Mesh).material = material
    }
  })
}

interface SeatSlide {
  startMs: number
  seatY: number
}
const seatSlides = new Map<string, SeatSlide>()
/** Lift the part currently hovers by while a snap is previewed (0 when there is no snap). */
let slideLiftM = 0
/** Where the ghost last previewed a snap: a part placed there slides in too. */
let pendingSeatSlide: { position: Vec3; atMs: number } | null = null

function startSeatSlides(ids: readonly string[]) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
  const now = performance.now()
  for (const id of ids) {
    const entry = partEntries.get(id)
    if (entry) seatSlides.set(id, { startMs: now, seatY: entry.group.position.y })
  }
}

function stepSeatSlides(nowMs: number) {
  for (const [id, slide] of seatSlides) {
    const entry = partEntries.get(id)
    const elapsed = nowMs - slide.startMs
    if (!entry || elapsed >= SEAT_SLIDE_MS) {
      if (entry) entry.group.position.y = slide.seatY
      seatSlides.delete(id)
      continue
    }
    entry.group.position.y = slide.seatY + seatLiftAt(elapsed)
  }
}

let lastSnapPreviewKey = ''
function publishSnapPreview(preview: SnapPreview | null) {
  const key = preview ? `${preview.tone}:${preview.text}` : ''
  if (key === lastSnapPreviewKey) return
  lastSnapPreviewKey = key
  emit('snapPreview', preview)
}

function updateGhostPose() {
  const spec = props.placing
  if (!spec || !spec.pointer) {
    ghostRoot.visible = false
    showSnapHoleGlow(null)
    clearMountState()
    emit('placingPoseChange', null)
    return
  }

  const rect = renderer.domElement.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) {
    ghostRoot.visible = false
    showSnapHoleGlow(null)
    clearMountState()
    emit('placingPoseChange', null)
    return
  }

  const ndcX = (spec.pointer.x / rect.width) * 2 - 1
  const ndcY = -(spec.pointer.y / rect.height) * 2 + 1
  if (updateMountGhost(ndcX, ndcY)) return
  ghostRoot.scale.setScalar(1)
  if (ghostFootprint) ghostFootprint.visible = true
  const hit = raycastSurface(ndcX, ndcY)
  if (!hit) {
    ghostRoot.visible = false
    showSnapHoleGlow(null)
    emit('placingPoseChange', null)
    return
  }

  const freePlace = spec.freeSnap || altHeld
  const waterPose = freePlace ? null : waterPoseAt(spec.partId, ndcX, ndcY, hit)
  if (waterPose) {
    publishSnapPreview(null)
    showSnapHoleGlow(null)
    pendingSeatSlide = null
    ghostRoot.position.set(...waterPose.position)
    if (waterPose.rotation) ghostRoot.quaternion.set(...waterPose.rotation)
    else ghostRoot.rotation.set(0, spec.rotationY, 0)
    ghostRoot.visible = true
    emit('placingPoseChange', {
      position: waterPose.position,
      yawRad: spec.rotationY,
      rotation: waterPose.rotation,
    })
    return
  }
  let snapped = snapPlacementPosition(hit, props.gridSnapM, freePlace)
  if (!freePlace) {
    const snapOptions = {
      partId: spec.partId,
      worldPosition: hit,
      yawRad: spec.rotationY,
      breadboards: getPlacedBreadboards(),
      localPins: ghostLocalPins.length > 0 ? ghostLocalPins : undefined,
      magnetRadiusM: magnetRadiusAt(hit),
      blockedHoles: takenHolesExcept([]),
    }
    const explained = explainBreadboardSnap(snapOptions)
    publishSnapPreview(snapPreviewOf(explained))
    showSnapHoleGlow(explained)
    if (explained?.match) {
      snapped = explained.match.snappedPosition
    }
    pendingSeatSlide = explained?.match ? { position: snapped, atMs: performance.now() } : null
  } else {
    publishSnapPreview(null)
    showSnapHoleGlow(null)
    pendingSeatSlide = null
  }
  ghostRoot.position.set(snapped[0], snapped[1] + (pendingSeatSlide ? SEAT_LIFT_M : 0), snapped[2])
  ghostRoot.rotation.set(0, spec.rotationY, 0)
  ghostRoot.visible = true
  const taken = takenHolesExcept([])
  const sharedHoles =
    taken.size > 0
      ? findTakenHoleContacts({
          part: {
            id: '__ghost__',
            partId: spec.partId,
            position: snapped,
            rotation: [0, Math.sin(spec.rotationY / 2), 0, Math.cos(spec.rotationY / 2)],
          },
          breadboards: getPlacedBreadboards(),
          taken,
          localPins: ghostLocalPins.length > 0 ? ghostLocalPins : undefined,
        }).map((c) => c.to.pinId)
      : []
  if (sharedHoles.length > 0) {
    // Dropping here would put a leg into a used hole: show why and do not place on release.
    publishSnapPreview({ tone: 'warn', text: sharedHoleMessage(sharedHoles) })
    emit('placingPoseChange', null)
    return
  }
  emit('placingPoseChange', { position: snapped, yawRad: spec.rotationY })
}

function resolveCenterDropPosition(): Vec3 {
  const hit = raycastSurface(0, 0)
  if (hit) {
    return snapPlacementPosition(hit, props.gridSnapM, false)
  }
  const fallback: Vec3 = controls ? [controls.target.x, 0, controls.target.z] : [0, 0, 0]
  return snapPlacementPosition(fallback, props.gridSnapM, false)
}

function updateTransformSnap() {
  if (!transformControls) return
  transformControls.setTranslationSnap(shiftHeld ? null : props.gridSnapM)
  transformControls.setRotationSnap(shiftHeld ? null : ROTATE_SNAP_RAD)
}

function syncTransformControls() {
  if (!transformControls) return
  if (
    props.locked ||
    props.placing ||
    props.activeTool === 'hand' ||
    props.activeTool === 'select' ||
    props.activeTool === 'wire'
  ) {
    transformControls.detach()
    return
  }

  let targetGroup: Object3D | null = null
  // A mounted board is moved with its host: it gets no gizmo of its own (9.17).
  const everySelected = selectionIds()
  const selected = movableIds(everySelected)
  if (selected.length > 1) {
    const groups = selected
      .map((id) => partEntries.get(id)?.group)
      .filter((g): g is Group => Boolean(g?.visible))
    if (groups.length > 1) {
      // Keep the pivot where the user is dragging it.
      if (!(isGizmoDragging && transformControls.object === groupPivot)) {
        const centre = new Vector3()
        for (const g of groups) centre.add(g.position)
        centre.divideScalar(groups.length)
        groupPivot.position.copy(centre)
        groupPivot.quaternion.identity()
      }
      targetGroup = groupPivot
    } else if (groups.length === 1) {
      targetGroup = groups[0] ?? null
    }
  } else if (selected.length === 1) {
    const entry = partEntries.get(selected[0]!)
    if (entry && entry.group.visible) targetGroup = entry.group
  } else if (everySelected.length === 0 && props.selectedModelId) {
    const modelEntry = sceneModelEntries.get(props.selectedModelId)
    if (modelEntry && modelEntry.group.visible && !modelEntry.locked) {
      targetGroup = modelEntry.group
    }
  }

  if (!targetGroup) {
    transformControls.detach()
    return
  }
  transformControls.setMode(props.activeTool === 'rotate' ? 'rotate' : 'translate')
  updateTransformSnap()
  if (transformControls.object !== targetGroup) {
    transformControls.attach(targetGroup)
  }
}

function syncViewportSize() {
  const parent = renderer.domElement.parentElement
  const cam = activeCamera.value
  if (!parent || !cam) return
  const width = Math.floor(parent.clientWidth)
  const height = Math.floor(parent.clientHeight)
  if (width <= 0 || height <= 0) return
  renderer.setSize(width, height, true)
  if (cam instanceof PerspectiveCamera) {
    cam.aspect = width / height
    cam.updateProjectionMatrix()
  }
}

interface CameraTween {
  startTime: number
  durationMs: number
  fromPos: Vec3
  fromTarget: Vec3
  toPos: Vec3
  toTarget: Vec3
  targetPreset: SceneCameraPreset
}

let tween: CameraTween | null = null

/**
 * Orbit/pan/zoom report the camera once the user has stopped for a moment. OrbitControls fires
 * start/end on EVERY mouse-wheel step, and each report replaces the project document, so saving
 * per step made every zoom tick re-run nets, occupancy and the parts/wires sync (FPS drop).
 */
const CAMERA_SAVE_DELAY_MS = 300
let cameraSaveTimer: ReturnType<typeof setTimeout> | null = null

function cancelCameraSave() {
  if (cameraSaveTimer !== null) {
    clearTimeout(cameraSaveTimer)
    cameraSaveTimer = null
  }
}

function scheduleCameraSave() {
  cancelCameraSave()
  cameraSaveTimer = setTimeout(() => {
    cameraSaveTimer = null
    if (!tween) emitCurrentCamera(activePreset)
  }, CAMERA_SAVE_DELAY_MS)
}

/** Report a pending camera move now (before unmount, so the last view is still saved). */
function flushCameraSave() {
  if (cameraSaveTimer === null) return
  cancelCameraSave()
  if (!tween) emitCurrentCamera(activePreset)
}

function emitCurrentCamera(preset: SceneCameraPreset) {
  const cam = activeCamera.value
  if (!cam || !controls) return
  emit('cameraChange', {
    preset,
    position: roundVec3([cam.position.x, cam.position.y, cam.position.z]),
    target: roundVec3([controls.target.x, controls.target.y, controls.target.z]),
  })
}

function applyPoseImmediate(pose: SceneCameraPose) {
  const cam = activeCamera.value
  if (!cam || !controls) return
  isApplyingExternalPose = true
  tween = null
  activePreset = pose.preset
  cam.position.set(pose.position[0], pose.position[1], pose.position[2])
  controls.target.set(pose.target[0], pose.target[1], pose.target[2])
  cam.lookAt(controls.target)
  controls.update()
  isApplyingExternalPose = false
}

function startTween(targetPose: SceneCameraPose) {
  const cam = activeCamera.value
  if (!cam || !controls) return
  cancelCameraSave()
  tween = {
    startTime: performance.now(),
    durationMs: SCENE_DEFAULTS.cameraAnimationMs,
    fromPos: [cam.position.x, cam.position.y, cam.position.z],
    fromTarget: [controls.target.x, controls.target.y, controls.target.z],
    toPos: targetPose.position,
    toTarget: targetPose.target,
    targetPreset: targetPose.preset,
  }
}

/** OrbitControls ignores a button mapped to a value that is not a MOUSE action. */
const NO_MOUSE_ACTION = -1 as unknown as MOUSE

function setupControls() {
  const cam = activeCamera.value
  if (!cam || controls) return

  const nextControls = new OrbitControls(cam, renderer.domElement)
  nextControls.enableDamping = true
  nextControls.dampingFactor = 0.08
  nextControls.screenSpacePanning = true
  nextControls.minDistance = 0.05
  nextControls.maxDistance = 20.0
  nextControls.maxPolarAngle = Math.PI * 0.495
  // Viewport Tools v1: middle-drag orbits, right-drag pans, scroll zooms. Left-drag is set per
  // press (Hand pans, Alt orbits, other tools use it for selection) in onCanvasPointerDown.
  nextControls.mouseButtons = {
    LEFT: NO_MOUSE_ACTION,
    MIDDLE: MOUSE.ROTATE,
    RIGHT: MOUSE.PAN,
  }

  nextControls.addEventListener('start', () => {
    if (isApplyingExternalPose) return
    cancelCameraSave()
    tween = null
    activePreset = 'orbit'
    emit('cameraMoveStart')
  })

  nextControls.addEventListener('end', () => {
    if (isApplyingExternalPose || tween) return
    scheduleCameraSave()
  })

  controls = nextControls
  applyPoseImmediate(props.camera)

  const tc = new TransformControls(cam, renderer.domElement)
  tc.setSpace('world')
  tc.setSize(0.75)
  tc.setColors('#ef4444', '#16a34a', '#2563eb', '#e0501f')
  tc.minY = 0
  tc.showXY = false
  tc.showYZ = false
  tc.showXZ = false

  // Remove negative-direction translate arrowheads so only the clean +X/+Y/+Z 3-arrow handle renders
  // and no downward -Y cone pokes through the floor plane.
  const helper = tc.getHelper()
  const gizmoObj = helper.children.find(
    (child) => (child as { isTransformControlsGizmo?: boolean }).isTransformControlsGizmo,
  ) as
    | {
        gizmo?: { translate?: Group }
        picker?: { translate?: Group }
      }
    | undefined
  for (const container of [gizmoObj?.gizmo?.translate, gizmoObj?.picker?.translate]) {
    if (!container) continue
    const toRemove: Object3D[] = []
    for (const child of container.children) {
      const mesh = child as {
        geometry?: {
          computeBoundingBox?: () => void
          boundingBox?: { getCenter: (t: Vector3) => Vector3 }
        }
      }
      if (!mesh.geometry?.computeBoundingBox) continue
      mesh.geometry.computeBoundingBox()
      if (!mesh.geometry.boundingBox) continue
      const c = mesh.geometry.boundingBox.getCenter(tempVec)
      if (c.x < -0.15 || c.y < -0.15 || c.z < -0.15) {
        toRemove.push(child)
      }
    }
    for (const obj of toRemove) {
      container.remove(obj)
    }
  }
  tc.addEventListener('dragging-changed', (event) => {
    const dragging = Boolean(event.value)
    isGizmoDragging = dragging
    if (controls) controls.enabled = !dragging
    updateCursor()

    const attached = tc.object
    if (attached === groupPivot) {
      if (dragging) {
        isGizmoDragging = true
        gizmoTargetKind = 'group'
        gizmoTargetId = '__group__'
        groupDrag = {
          pivotPos: groupPivot.position.clone(),
          pivotQuat: groupPivot.quaternion.clone(),
          items: movableIds(selectionIds()).flatMap((id) => {
            const entry = partEntries.get(id)
            if (!entry) return []
            return [
              {
                id,
                pos: entry.group.position.clone(),
                quat: entry.group.quaternion.clone(),
                transform: readGroupTransform(entry.group),
              },
            ]
          }),
        }
        captureMountFollowers(groupDrag.items.map((item) => item.id))
      } else {
        finishGroupDrag()
      }
      return
    }
    const partId =
      typeof attached?.userData.partInstanceId === 'string'
        ? attached.userData.partInstanceId
        : null
    const modelId =
      typeof attached?.userData.sceneModelId === 'string' ? attached.userData.sceneModelId : null

    if (dragging && attached && (partId || modelId)) {
      gizmoTargetKind = partId ? 'part' : 'model'
      gizmoTargetId = partId ?? modelId
      gizmoStartTransform = readGroupTransform(attached)
      if (partId) captureMountFollowers([partId])
    } else if (!dragging && gizmoTargetId) {
      const start = gizmoStartTransform
      const finishedId = gizmoTargetId
      const finishedKind = gizmoTargetKind
      gizmoTargetId = null
      gizmoTargetKind = null
      gizmoStartTransform = null
      if (finishedKind === 'part') {
        const entry = partEntries.get(finishedId)
        if (entry && start) {
          entry.group.position.y = clampAboveFloor(entry.group.position.y)
          updateMountFollowers()
          const finalTransform = readGroupTransform(entry.group)
          if (!transformsEqual(start, finalTransform)) {
            const shared = sharedHolesAfterMove([finishedId])
            if (shared.length > 0) {
              refuseMove([{ id: finishedId, transform: start }], shared)
            } else {
              emit('partTransformCommit', finishedId, finalTransform)
            }
          }
        }
        mountFollowers = []
        emit('partTransformEnd')
      } else if (finishedKind === 'model') {
        const modelEntry = sceneModelEntries.get(finishedId)
        if (modelEntry && start) {
          modelEntry.group.position.y = clampAboveFloor(modelEntry.group.position.y)
          const finalTransform = readGroupTransform(modelEntry.group)
          if (!transformsEqual(start, finalTransform)) {
            emit('modelTransformCommit', finishedId, finalTransform)
          }
        }
      }
    }
  })

  tc.addEventListener('objectChange', () => {
    if (!isGizmoDragging || !gizmoTargetId) return
    const attached = tc.object
    if (!attached) return
    if (attached === groupPivot) {
      applyGroupDrag()
      return
    }
    attached.position.y = clampAboveFloor(attached.position.y)
    if (gizmoTargetKind === 'part') {
      updateMountFollowers()
      emit('partTransformPreview', gizmoTargetId, readGroupTransform(attached))
    }
  })

  transformControls = tc
  scene.value.add(helper)
  scene.value.add(groupPivot)
  updateTransformSnap()
  syncTransformControls()
}

const tmpDelta = new Vector3()
const tmpQuat = new Quaternion()

/** Move/rotate every part of the group by what the pivot has moved/rotated since the drag began. */
function applyGroupDrag() {
  const drag = groupDrag
  if (!drag) return
  const dq = tmpQuat.copy(groupPivot.quaternion).multiply(drag.pivotQuat.clone().invert())
  const dp = tmpDelta.copy(groupPivot.position).sub(drag.pivotPos)
  for (const item of drag.items) {
    const entry = partEntries.get(item.id)
    if (!entry) continue
    entry.group.position
      .copy(item.pos)
      .sub(drag.pivotPos)
      .applyQuaternion(dq)
      .add(drag.pivotPos)
      .add(dp)
    entry.group.position.y = clampAboveFloor(entry.group.position.y)
    entry.group.quaternion.copy(dq).multiply(item.quat)
  }
  updateMountFollowers()
  const active = props.selectedPartId ? partEntries.get(props.selectedPartId) : undefined
  if (active && props.selectedPartId) {
    emit('partTransformPreview', props.selectedPartId, readGroupTransform(active.group))
  }
}

function finishGroupDrag() {
  const drag = groupDrag
  groupDrag = null
  isGizmoDragging = false
  gizmoTargetId = null
  gizmoTargetKind = null
  if (controls) controls.enabled = true
  updateCursor()
  if (drag) {
    const changed: { id: string; transform: PartTransform }[] = []
    for (const item of drag.items) {
      const entry = partEntries.get(item.id)
      if (!entry) continue
      const finalTransform = readGroupTransform(entry.group)
      if (!transformsEqual(item.transform, finalTransform)) {
        changed.push({ id: item.id, transform: finalTransform })
      }
    }
    const shared = changed.length > 0 ? sharedHolesAfterMove(drag.items.map((i) => i.id)) : []
    if (shared.length > 0) {
      refuseMove(drag.items, shared)
    } else if (changed.length > 0) {
      emit('partsTransformCommit', changed)
    }
  }
  mountFollowers = []
  emit('partTransformEnd')
}

/** Screen rectangle (canvas pixels) around a part's projected bounding box. */
function projectedPartRect(entry: PlacedPartEntry): ScreenRect | null {
  const cam = activeCamera.value
  if (!cam || !entry.group.visible) return null
  const el = renderer.domElement
  const w = el.clientWidth
  const h = el.clientHeight
  if (w <= 0 || h <= 0) return null
  entry.group.updateMatrixWorld(true)
  const { min, max } = entry.bounds
  const points: { x: number; y: number }[] = []
  const corner = new Vector3()
  for (const x of [min[0], max[0]]) {
    for (const y of [min[1], max[1]]) {
      for (const z of [min[2], max[2]]) {
        corner.set(x, y, z).applyMatrix4(entry.group.matrixWorld).project(cam)
        // Behind the camera: the projection is meaningless, skip the corner.
        if (corner.z > 1) continue
        points.push({ x: ((corner.x + 1) / 2) * w, y: ((1 - corner.y) / 2) * h })
      }
    }
  }
  return boundsOfPoints(points)
}

function finishBoxDrag(event: PointerEvent | null) {
  window.removeEventListener('pointermove', onWindowBoxMove)
  window.removeEventListener('pointerup', onWindowBoxUp)
  window.removeEventListener('pointercancel', onWindowBoxCancel)
  const drag = boxDrag
  boxDrag = null
  emit('boxSelectRect', null)
  updateCursor()
  if (!drag?.active || !event) return
  const rect = renderer.domElement.getBoundingClientRect()
  const box = rectFromCorners(
    drag.startClientX - rect.left,
    drag.startClientY - rect.top,
    event.clientX - rect.left,
    event.clientY - rect.top,
  )
  const items = [...partEntries.values()].map((entry) => ({
    id: entry.id,
    bounds: projectedPartRect(entry),
  }))
  emit('selectParts', boxSelectHits(box, items), drag.mode)
}

function onWindowBoxMove(event: PointerEvent) {
  const drag = boxDrag
  if (!drag) return
  const dist = Math.hypot(event.clientX - drag.startClientX, event.clientY - drag.startClientY)
  if (!drag.active && dist >= CLICK_DRAG_THRESHOLD_PX) {
    drag.active = true
    pointerClick = null
    setBoxCursor()
  }
  if (!drag.active) return
  const rect = renderer.domElement.getBoundingClientRect()
  emit(
    'boxSelectRect',
    rectFromCorners(
      drag.startClientX - rect.left,
      drag.startClientY - rect.top,
      event.clientX - rect.left,
      event.clientY - rect.top,
    ),
  )
}

function onWindowBoxUp(event: PointerEvent) {
  finishBoxDrag(event)
}

function onWindowBoxCancel() {
  finishBoxDrag(null)
}

function setBoxCursor() {
  renderer.domElement.style.cursor = 'crosshair'
}

/** Left button: Hand pans, Alt and the read-only View tool orbit, every other tool leaves it to selection and gizmos. */
function applyLeftButtonMapping(event: PointerEvent) {
  if (!controls || event.button !== 0) return
  controls.mouseButtons.LEFT =
    event.altKey || props.activeTool === 'view'
      ? MOUSE.ROTATE
      : props.activeTool === 'hand' && !props.placing
        ? MOUSE.PAN
        : NO_MOUSE_ACTION
}

function onCanvasPointerDown(event: PointerEvent) {
  applyLeftButtonMapping(event)
  if (event.altKey || (event.button === 0 && props.activeTool === 'hand')) {
    // Camera move only: no clicks, selection or box.
    pointerClick = null
    return
  }
  if (props.placing) return
  if (transformControls?.axis || isGizmoDragging) return

  const ndc = clientToNdc(event.clientX, event.clientY)
  if (!ndc) return

  // Bend handles of the selected wire: drag to move, right-click to remove (Wire Hop-overs v1).
  if ((event.button === 0 || event.button === 2) && bendHandlesEnabled()) {
    const bendHit = raycastWireBendHandle(ndc.x, ndc.y)
    if (bendHit) {
      event.preventDefault()
      event.stopPropagation()
      pointerClick = null
      const bends = wireBendsOf(bendHit.wireId)
      if (event.button === 2) {
        bends.splice(bendHit.index, 1)
        emit('selectWireBend', null)
        emit('wireBendsCommit', bendHit.wireId, bends)
        return
      }
      bendDrag = {
        wireId: bendHit.wireId,
        index: bendHit.index,
        bends,
        plane: new Plane(new Vector3(0, 1, 0), -bendHit.point.y),
        startClientX: event.clientX,
        startClientY: event.clientY,
        moved: false,
      }
      if (controls) controls.enabled = false
      if (transformControls) transformControls.enabled = false
      renderer.domElement.style.cursor = 'grabbing'
      window.addEventListener('pointermove', onWindowBendDragMove)
      window.addEventListener('pointerup', onWindowBendDragUp)
      window.addEventListener('pointercancel', onWindowBendDragUp)
      syncWireHandles()
      return
    }
  }

  // Right-click on a walking-person waypoint dot deletes that waypoint (World and Custom Parts v1 B)
  if (event.button === 2) {
    const wpHit = raycastPersonWaypoint(ndc.x, ndc.y)
    if (wpHit) {
      event.preventDefault()
      event.stopPropagation()
      emit('personWaypointDelete', wpHit.personId, wpHit.index)
    }
    return
  }

  if (event.button !== 0) return

  // 1. Zone resize handle drag (works even while simulation is running)
  const zoneHandle = raycastZoneHandle(ndc.x, ndc.y)
  if (zoneHandle) {
    const zone = props.zones.find((z) => z.id === zoneHandle.zoneId)
    const cam = activeCamera.value
    if (zone && cam) {
      const cx = (zone.min[0] + zone.max[0]) / 2
      const cy = (zone.min[1] + zone.max[1]) / 2
      const cz = (zone.min[2] + zone.max[2]) / 2
      const handlePos = new Vector3(
        zoneHandle.axis === 0 ? (zoneHandle.sign < 0 ? zone.min[0] : zone.max[0]) : cx,
        zoneHandle.axis === 1 ? (zoneHandle.sign < 0 ? zone.min[1] : zone.max[1]) : cy,
        zoneHandle.axis === 2 ? (zoneHandle.sign < 0 ? zone.min[2] : zone.max[2]) : cz,
      )
      const axisVec = new Vector3(
        zoneHandle.axis === 0 ? 1 : 0,
        zoneHandle.axis === 1 ? 1 : 0,
        zoneHandle.axis === 2 ? 1 : 0,
      )
      const camDir = new Vector3()
      cam.getWorldDirection(camDir)
      const side = new Vector3().crossVectors(axisVec, camDir)
      const planeNormal = new Vector3().crossVectors(side, axisVec).normalize()
      if (planeNormal.lengthSq() < 1e-4) {
        planeNormal.set(0, 1, 0)
      }
      const dragPlane = new Plane().setFromNormalAndCoplanarPoint(planeNormal, handlePos)
      activeZoneDrag = {
        zoneId: zone.id,
        axis: zoneHandle.axis,
        sign: zoneHandle.sign,
        initialMin: [...zone.min],
        initialMax: [...zone.max],
        currentMin: [...zone.min],
        currentMax: [...zone.max],
        dragPlane,
      }
      if (controls) controls.enabled = false
      if (transformControls) transformControls.enabled = false
      updateCursor()
      window.addEventListener('pointermove', onWindowWorldDragMove)
      window.addEventListener('pointerup', onWindowWorldDragUp)
      window.addEventListener('pointercancel', onWindowWorldDragUp)
      return
    }
  }

  // 2. Dragging an existing walking-person waypoint dot
  if (!props.drawingPathPersonId) {
    const wpHit = raycastPersonWaypoint(ndc.x, ndc.y)
    if (wpHit) {
      const person = props.people.find((p) => p.id === wpHit.personId)
      const initialPt = person?.waypoints[wpHit.index]
      if (initialPt) {
        activeWaypointDrag = {
          personId: wpHit.personId,
          index: wpHit.index,
          currentPoint: [...initialPt],
        }
        if (controls) controls.enabled = false
        if (transformControls) transformControls.enabled = false
        updateCursor()
        window.addEventListener('pointermove', onWindowWorldDragMove)
        window.addEventListener('pointerup', onWindowWorldDragUp)
        window.addEventListener('pointercancel', onWindowWorldDragUp)
        return
      }
    }
  }

  // 3. Draw path mode: wait for clean click on pointer up to append a floor waypoint
  if (props.drawingPathPersonId || props.water?.drawing) {
    pointerClick = {
      clientX: event.clientX,
      clientY: event.clientY,
      hitPartId: null,
      hitWireId: null,
      hitPersonId: null,
    }
    return
  }

  if (props.activeTool === 'wire' && !props.locked) {
    pointerClick = {
      clientX: event.clientX,
      clientY: event.clientY,
      hitPartId: null,
      hitWireId: null,
      hitPersonId: null,
    }
    return
  }

  const hitWireId = raycastWires(ndc.x, ndc.y)
  const hitId = hitWireId ? null : raycastParts(ndc.x, ndc.y)
  const waterHit = hitWireId || hitId ? null : raycastWater(ndc.x, ndc.y)
  const hitWater = waterHit && { kind: waterHit.kind, id: waterHit.id }
  const hitFireId = hitWireId || hitId || hitWater ? null : raycastFire(ndc.x, ndc.y)
  const hitPersonId =
    hitWireId || hitId || hitWater || hitFireId ? null : raycastPersonFigure(ndc.x, ndc.y)
  const hitModelId =
    hitWireId || hitId || hitWater || hitFireId || hitPersonId
      ? null
      : raycastUnlockedModels(ndc.x, ndc.y)

  // Live 3D part interaction while simulation is running/paused (2.5)
  if (props.locked && hitId) {
    const benchHit = raycastBenchSupplyControl(ndc.x, ndc.y)
    if (benchHit?.control === 'output' && benchHit.partId === hitId) {
      emit('benchSupplyOutputToggle', hitId)
      emit('selectPart', hitId)
      return
    }
    const entry = partEntries.get(hitId)
    if (entry && isButtonPartId(entry.controlPartId)) {
      activeButtonPressId = entry.id
      if (controls) controls.enabled = false
      emit('buttonPress', entry.id, true)
      emit('selectPart', entry.id)
      window.addEventListener('pointerup', onWindowButtonRelease)
      window.addEventListener('pointercancel', onWindowButtonRelease)
      return
    }
    const own = entry && entry.controls.length > 0 && controlUnderPointer(ndc.x, ndc.y, entry.id)
    if (entry && own && own.kind === 'control') {
      emit('selectPart', entry.id)
      emit('controlPress', entry.id, own.control.id, true)
      if (own.control.kind === 'button') {
        activeControlPress = { partId: entry.id, controlId: own.control.id }
        if (controls) controls.enabled = false
        window.addEventListener('pointerup', onWindowControlRelease)
        window.addEventListener('pointercancel', onWindowControlRelease)
      }
      return
    }
    if (entry && isPotPartId(entry.controlPartId)) {
      activePotDrag = {
        partId: entry.id,
        startX: event.clientX,
        startY: event.clientY,
        startRatio: entry.potRatio,
      }
      if (controls) controls.enabled = false
      emit('selectPart', entry.id)
      window.addEventListener('pointermove', onWindowPotMove)
      window.addEventListener('pointerup', onWindowPotUp)
      window.addEventListener('pointercancel', onWindowPotUp)
      return
    }
    if (entry && RFID_CARD_PART_IDS.has(entry.partId)) {
      const under = raycastSurface(ndc.x, ndc.y, entry.id)
      activeCardDrag = {
        partId: entry.id,
        startX: event.clientX,
        startY: event.clientY,
        offsetX: under ? entry.group.position.x - under[0] : 0,
        offsetZ: under ? entry.group.position.z - under[2] : 0,
        moved: false,
      }
      if (controls) controls.enabled = false
      emit('selectPart', entry.id)
      window.addEventListener('pointermove', onWindowCardMove)
      window.addEventListener('pointerup', onWindowCardUp)
      window.addEventListener('pointercancel', onWindowCardUp)
      return
    }
    if (entry && isSwitchPartId(entry.controlPartId)) {
      emit('switchToggle', entry.id)
      emit('selectPart', entry.id)
      return
    }
    if (entry && isDipSwitchPartId(entry.controlPartId)) {
      const subHit = raycastEntrySubObject(ndc.x, ndc.y, entry)
      let idx = subHit ? findDipSwitchIndex(subHit.object) : null
      if (idx === null && subHit && entry.content) {
        // Fallback: map hit point in local X (-0.00381 .. +0.00381) to nearest switch 0..3
        const localPt = entry.content.worldToLocal(subHit.point.clone())
        const norm = (localPt.x + 0.00508) / 0.01016
        idx = Math.min(3, Math.max(0, Math.floor(norm * 4)))
      }
      if (idx !== null) {
        emit('dipToggle', entry.id, idx)
      }
      emit('selectPart', entry.id)
      return
    }
    if (entry && isTouchPartId(entry.controlPartId)) {
      activeTouchPressId = entry.id
      if (controls) controls.enabled = false
      emit('touchInteract', entry.id, true)
      emit('selectPart', entry.id)
      window.addEventListener('pointerup', onWindowTouchRelease)
      window.addEventListener('pointercancel', onWindowTouchRelease)
      return
    }
    if (entry && isKeypadPartId(entry.controlPartId)) {
      const subHit = raycastEntrySubObject(ndc.x, ndc.y, entry)
      const key = subHit ? findKeypadKey(subHit.object) : null
      if (key) {
        activeKeypadPress = { partId: entry.id, key }
        if (controls) controls.enabled = false
        emit('keypadPress', entry.id, key, true)
        emit('selectPart', entry.id)
        window.addEventListener('pointerup', onWindowKeypadRelease)
        window.addEventListener('pointercancel', onWindowKeypadRelease)
        return
      }
    }
    if (entry && isIrRemotePartId(entry.controlPartId)) {
      const subHit = raycastEntrySubObject(ndc.x, ndc.y, entry)
      const key = subHit ? findIrRemoteKey(subHit.object) : null
      if (key) {
        activeIrKeyPress = { partId: entry.id, key }
        if (controls) controls.enabled = false
        emit('irKeyPress', entry.id, key, true)
        emit('selectPart', entry.id)
        window.addEventListener('pointerup', onWindowIrKeyRelease)
        window.addEventListener('pointercancel', onWindowIrKeyRelease)
        return
      }
    }
  }

  // A mounted board only slides off its host with Alt held (the app unmounts it then).
  const hitMounted = hitId !== null && mountedIdSet().has(hitId)
  if (
    !props.locked &&
    props.activeTool === 'move' &&
    hitId &&
    (!hitMounted || event.altKey || altHeld)
  ) {
    const entry = partEntries.get(hitId)
    if (entry) {
      const surfaceHit = raycastSurface(ndc.x, ndc.y, hitId)
      const startTransform = readGroupTransform(entry.group)
      const selected = hitMounted ? [hitId] : movableIds(selectionIds())
      const groupItems =
        selected.length > 1 && selected.includes(hitId)
          ? selected.flatMap((id) => {
              const other = partEntries.get(id)
              return other ? [{ id, startTransform: readGroupTransform(other.group) }] : []
            })
          : undefined
      surfaceSlide = {
        group: groupItems,
        mode: selectModeFromModifiers(event),
        partId: hitId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        moved: false,
        startTransform,
        offsetX: surfaceHit ? entry.group.position.x - surfaceHit[0] : 0,
        offsetZ: surfaceHit ? entry.group.position.z - surfaceHit[2] : 0,
      }
      captureMountFollowers(groupItems ? groupItems.map((i) => i.id) : [hitId])
      if (controls) controls.enabled = false
      if (transformControls) transformControls.enabled = false
      window.addEventListener('pointermove', onWindowSlideMove)
      window.addEventListener('pointerup', onWindowSlideUp)
      window.addEventListener('pointercancel', onWindowSlideUp)
      return
    }
  }

  if (!props.locked && props.activeTool === 'move' && hitWater?.kind === 'item') {
    const item = props.water?.items.find((i) => i.id === hitWater.id)
    if (item) {
      startItemDrag(event, { kind: 'water', item }, ndc.x, ndc.y)
      return
    }
  }
  if (!props.locked && props.activeTool === 'move' && hitFireId) {
    const item = props.fire?.items.find((i) => i.id === hitFireId)
    if (item) {
      startItemDrag(event, { kind: 'fire', item }, ndc.x, ndc.y)
      return
    }
  }

  pointerClick = {
    clientX: event.clientX,
    clientY: event.clientY,
    hitWater,
    hitFireId,
    hitPartId: hitId,
    hitWireId,
    hitPersonId,
    hitModelId,
  }

  // Dragging on empty space draws a selection box (Select, Move and Rotate tools).
  if (
    props.activeTool !== 'wire' &&
    props.activeTool !== 'view' &&
    !hitId &&
    !hitWireId &&
    !hitWater &&
    !hitFireId &&
    !hitPersonId &&
    !hitModelId &&
    !props.placing
  ) {
    boxDrag = {
      startClientX: event.clientX,
      startClientY: event.clientY,
      mode: selectModeFromModifiers(event),
      active: false,
    }
    window.addEventListener('pointermove', onWindowBoxMove)
    window.addEventListener('pointerup', onWindowBoxUp)
    window.addEventListener('pointercancel', onWindowBoxCancel)
  }
}

const facingDown = new Quaternion(...FACING_DOWN)
function isFacingDown(q: Quaternion): boolean {
  return q.angleTo(facingDown) < 0.01
}

function onWindowSlideMove(event: PointerEvent) {
  if (!surfaceSlide) return
  const entry = partEntries.get(surfaceSlide.partId)
  if (!entry) return

  const dist = Math.hypot(
    event.clientX - surfaceSlide.startClientX,
    event.clientY - surfaceSlide.startClientY,
  )
  if (!surfaceSlide.moved && dist >= CLICK_DRAG_THRESHOLD_PX) {
    surfaceSlide.moved = true
    if (props.selectedPartId !== surfaceSlide.partId) {
      emit('selectPart', surfaceSlide.partId)
    }
    updateCursor()
  }
  if (!surfaceSlide.moved) return

  const ndc = clientToNdc(event.clientX, event.clientY)
  if (!ndc) return
  const surfaceHit = raycastSurface(ndc.x, ndc.y, surfaceSlide.partId)
  if (!surfaceHit) return

  const rawPos: Vec3 = [
    surfaceHit[0] + surfaceSlide.offsetX,
    surfaceHit[1],
    surfaceHit[2] + surfaceSlide.offsetZ,
  ]
  const freeSnap = event.shiftKey || shiftHeld || event.altKey || altHeld
  let snapped = snapPlacementPosition(rawPos, props.gridSnapM, freeSnap)
  const waterPose =
    freeSnap || surfaceSlide.group ? null : waterPoseAt(entry.partId, ndc.x, ndc.y, rawPos)
  // The sensor holder turns an HC-SR04 down; away from it the sensor stands up again.
  if (waterPose?.rotation) entry.group.quaternion.set(...waterPose.rotation)
  else if (!surfaceSlide.group && isFacingDown(entry.group.quaternion)) {
    const [x, y, z, w] = surfaceSlide.startTransform.rotation
    entry.group.quaternion.set(x, y, z, w)
    if (isFacingDown(entry.group.quaternion)) entry.group.quaternion.identity()
  }
  if (waterPose) {
    snapped = waterPose.position
    publishSnapPreview(null)
    showSnapHoleGlow(null)
    slideLiftM = 0
  } else if (!freeSnap) {
    const explained = explainBreadboardSnap({
      partId: entry.partId,
      worldPosition: rawPos,
      yawRad: yawRadFromQuat(readGroupTransform(entry.group).rotation),
      breadboards: getPlacedBreadboards(entry.id),
      localPins: entry.localPins.length > 0 ? entry.localPins : undefined,
      magnetRadiusM: magnetRadiusAt(rawPos),
      blockedHoles: takenHolesExcept(
        surfaceSlide.group?.map((item) => item.id) ?? [surfaceSlide.partId],
      ),
    })
    publishSnapPreview(snapPreviewOf(explained))
    showSnapHoleGlow(explained, entry.id)
    slideLiftM = explained?.match ? SEAT_LIFT_M : 0
    if (explained?.match) {
      snapped = explained.match.snappedPosition
    }
  } else {
    publishSnapPreview(null)
    showSnapHoleGlow(null)
    slideLiftM = 0
  }
  entry.group.position.set(snapped[0], snapped[1] + slideLiftM, snapped[2])
  for (const item of surfaceSlide.group ?? []) {
    if (item.id === surfaceSlide.partId) continue
    const other = partEntries.get(item.id)
    if (!other) continue
    other.group.position.set(
      item.startTransform.position[0] + snapped[0] - surfaceSlide.startTransform.position[0],
      item.startTransform.position[1] +
        snapped[1] -
        surfaceSlide.startTransform.position[1] +
        slideLiftM,
      item.startTransform.position[2] + snapped[2] - surfaceSlide.startTransform.position[2],
    )
  }
  updateMountFollowers()
  emit('partTransformPreview', surfaceSlide.partId, readGroupTransform(entry.group))
}

function onWindowSlideUp(event?: PointerEvent) {
  publishSnapPreview(null)
  showSnapHoleGlow(null)
  window.removeEventListener('pointermove', onWindowSlideMove)
  window.removeEventListener('pointerup', onWindowSlideUp)
  window.removeEventListener('pointercancel', onWindowSlideUp)
  window.removeEventListener('pointermove', onWindowWorldDragMove)
  window.removeEventListener('pointerup', onWindowWorldDragUp)
  window.removeEventListener('pointercancel', onWindowWorldDragUp)
  window.removeEventListener('pointerup', onWindowButtonRelease)
  window.removeEventListener('pointercancel', onWindowButtonRelease)
  window.removeEventListener('pointermove', onWindowPotMove)
  window.removeEventListener('pointerup', onWindowPotUp)
  window.removeEventListener('pointercancel', onWindowPotUp)

  if (controls && !isGizmoDragging) {
    controls.enabled = true
  }
  if (transformControls) {
    transformControls.enabled = true
  }

  const slide = surfaceSlide
  surfaceSlide = null
  updateCursor()
  if (!slide) return

  const entry = partEntries.get(slide.partId)
  const seatLift = slideLiftM
  slideLiftM = 0
  if (slide.moved && seatLift > 0) {
    // The part hovered above its seat during the preview: commit the seated pose, slide in.
    for (const item of slide.group ?? [{ id: slide.partId }]) {
      const held = partEntries.get(item.id)
      if (held) held.group.position.y -= seatLift
    }
  }
  const seatIds = seatLift > 0 ? (slide.group ?? [{ id: slide.partId }]).map((i) => i.id) : []
  updateMountFollowers()
  mountFollowers = []
  if (!slide.moved) {
    if (slide.mode === 'replace') {
      emit('selectPart', slide.partId)
      if (event) clickKnob(slide.partId, event)
    } else emit('selectParts', [slide.partId], slide.mode)
    return
  }
  if (slide.group) {
    const changed: { id: string; transform: PartTransform }[] = []
    for (const item of slide.group) {
      const other = partEntries.get(item.id)
      if (!other) continue
      other.group.position.y = clampAboveFloor(other.group.position.y)
      const finalTransform = readGroupTransform(other.group)
      if (!transformsEqual(item.startTransform, finalTransform)) {
        changed.push({ id: item.id, transform: finalTransform })
      }
    }
    const shared = changed.length > 0 ? sharedHolesAfterMove(slide.group.map((i) => i.id)) : []
    if (shared.length > 0) {
      refuseMove(
        slide.group.map((i) => ({ id: i.id, transform: i.startTransform })),
        shared,
      )
      emit('partTransformEnd')
      return
    }
    if (changed.length > 0) emit('partsTransformCommit', changed)
    startSeatSlides(seatIds)
    emit('partTransformEnd')
    return
  }
  if (entry) {
    entry.group.position.y = clampAboveFloor(entry.group.position.y)
    const finalTransform = readGroupTransform(entry.group)
    if (!transformsEqual(slide.startTransform, finalTransform)) {
      const shared = sharedHolesAfterMove([slide.partId])
      if (shared.length > 0) {
        refuseMove([{ id: slide.partId, transform: slide.startTransform }], shared)
        emit('partTransformEnd')
        return
      }
      emit('partTransformCommit', slide.partId, finalTransform)
    }
  }
  startSeatSlides(seatIds)
  emit('partTransformEnd')
}

function onCanvasPointerMove(event: PointerEvent) {
  if (
    props.placing ||
    isGizmoDragging ||
    surfaceSlide ||
    itemDrag ||
    activeZoneDrag ||
    activeWaypointDrag ||
    bendDrag
  ) {
    return
  }
  if (transformControls?.axis) {
    setHoveredPart(null)
    return
  }
  const ndc = clientToNdc(event.clientX, event.clientY)
  if (!ndc) return

  if (props.drawingPathPersonId) {
    pathPreviewCursor = raycastFloorPoint(ndc.x, ndc.y)
    syncPersonPaths()
    return
  }

  if (props.water?.drawing) {
    const end = pickHoseEnd(ndc.x, ndc.y)
    setHoveredPart(end?.kind === 'part' ? end.id : null)
    const surface = raycastWater(ndc.x, ndc.y)?.point.toArray() ?? raycastSurface(ndc.x, ndc.y)
    waterView.setDraft(props.water.drawing.from, surface)
    return
  }

  if (props.activeTool === 'wire' && !props.locked) {
    setHoveredPart(null)
    const pinPick = pickPinAtPointer(event.clientX, event.clientY)
    setHoveredWirePin(pinPick)
    if (props.draftWire && !pinPick) {
      const surface = raycastSurface(ndc.x, ndc.y)
      draftCursorWorld = surface ? [surface[0], surface[1] + 0.014, surface[2]] : null
      syncDraftWireVisual()
    }
    return
  }

  if (hoveredWirePin) {
    setHoveredWirePin(null)
  }
  setHoveredPart(props.activeTool === 'hand' ? null : raycastParts(ndc.x, ndc.y))
  syncControlHover(hoveredPartId, event)
}

function onCanvasPointerUp(event: PointerEvent) {
  if (!pointerClick) return
  const click = pointerClick
  pointerClick = null
  if (event.button !== 0 || isGizmoDragging) return

  const dist = Math.hypot(event.clientX - click.clientX, event.clientY - click.clientY)
  if (dist >= CLICK_DRAG_THRESHOLD_PX) return

  if (props.drawingPathPersonId) {
    const ndc = clientToNdc(event.clientX, event.clientY)
    if (ndc) {
      const floorPt = raycastFloorPoint(ndc.x, ndc.y)
      if (floorPt) {
        emit('personWaypointAdd', props.drawingPathPersonId, floorPt)
      }
    }
    return
  }

  if (props.water?.drawing) {
    const ndc = clientToNdc(event.clientX, event.clientY)
    const end = ndc && pickHoseEnd(ndc.x, ndc.y)
    if (end) emit('waterHosePick', end)
    return
  }

  if (props.activeTool === 'wire' && !props.locked) {
    const pinPick = pickPinAtPointer(event.clientX, event.clientY)
    if (pinPick && isWirePinOccupied(pinPick.partInstanceId, pinPick.pinId)) {
      return
    }
    if (!props.draftWire) {
      if (pinPick) emit('wireStart', pinPick)
      return
    }
    if (pinPick) {
      const samePin =
        pinPick.partInstanceId === props.draftWire.from.partInstanceId &&
        pinPick.pinId === props.draftWire.from.pinId
      if (!samePin) emit('wireFinish', pinPick)
      return
    }
    const ndc = clientToNdc(event.clientX, event.clientY)
    if (ndc) {
      const hit = raycastSurface(ndc.x, ndc.y)
      if (hit) {
        emit('wireAddBend', [hit[0], hit[1] + 0.015, hit[2]])
      }
    }
    return
  }

  const clickMode = selectModeFromModifiers(event)
  if (click.hitWireId) {
    emit('selectWire', click.hitWireId)
  } else if (click.hitPartId) {
    if (clickMode === 'replace') {
      emit('selectPart', click.hitPartId)
      clickKnob(click.hitPartId, event)
    } else emit('selectParts', [click.hitPartId], clickMode)
  } else if (clickMode !== 'replace') {
    // Shift/Ctrl on empty space keeps the selection.
  } else if (click.hitWater) {
    if (click.hitWater.kind === 'hose') emit('waterHoseSelect', click.hitWater.id)
    else emit('waterItemSelect', click.hitWater.id)
  } else if (click.hitFireId) {
    emit('fireItemSelect', click.hitFireId)
  } else if (click.hitPersonId) {
    emit('personSelect', click.hitPersonId)
  } else if (click.hitModelId) {
    emit('selectModel', click.hitModelId)
  } else if (
    props.selectedPartId !== null ||
    props.selectedPartIds.length > 0 ||
    props.selectedWireId !== null ||
    props.selectedModelId !== null ||
    props.water?.selectedItemId ||
    props.water?.selectedHoseId ||
    props.fire?.selectedItemId
  ) {
    emit('selectPart', null)
    emit('selectWire', null)
    emit('selectModel', null)
  }
}

function onCanvasPointerLeave() {
  syncControlHover(null)
  setHoveredPart(null)
  setHoveredWirePin(null)
}

function onWindowKeyChange(event: KeyboardEvent) {
  if (event.key === 'Alt') {
    altHeld = event.type === 'keydown'
    return
  }
  if (event.key !== 'Shift') return
  const next = event.type === 'keydown'
  if (shiftHeld !== next) {
    shiftHeld = next
    updateTransformSnap()
  }
}

function onWindowBlur() {
  altHeld = false
  if (shiftHeld) {
    shiftHeld = false
    updateTransformSnap()
  }
}

watch(
  activeCamera,
  (cam) => {
    if (cam && !controls) setupControls()
  },
  { immediate: true },
)

onMounted(() => {
  scene.value.add(partsRoot)
  scene.value.add(wiresRoot)
  scene.value.add(draftWireRoot)
  scene.value.add(wireHandlesRoot)
  scene.value.add(netPinsRoot)
  scene.value.add(ghostRoot)
  scene.value.add(holeGlowRoot)
  scene.value.add(zonesRoot)
  scene.value.add(networkRoot)
  syncNetwork()
  scene.value.add(peopleRoot)
  scene.value.add(personPathsRoot)
  scene.value.add(waterView.root)
  scene.value.add(waterView.draftRoot)
  scene.value.add(fireView.root)
  scene.value.add(modelsRoot)
  scene.value.add(pinHighlightMarker)
  scene.value.add(cameraCone)
  syncCameraCone()
  scene.value.add(sensorBeamLine)
  syncSensorBeam()
  setupControls()
  syncPlacedParts(props.parts)
  syncWires()
  syncNetPinHighlights()
  syncZones()
  syncPeople()
  syncPersonPaths()
  waterView.update(props.water)
  syncFire()
  syncSceneModels(props.models)
  syncGhostModel(props.placing)
  updateGhostPose()
  syncPinHighlight()

  applyShadowMapSize()
  const parent = renderer.domElement.parentElement
  if (parent && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => syncViewportSize())
    resizeObserver.observe(parent)
  }
  syncViewportSize()

  // Capture phase so Move-mode surface slide disables OrbitControls before OrbitControls starts.
  renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown, { capture: true })
  renderer.domElement.addEventListener('pointermove', onCanvasPointerMove)
  renderer.domElement.addEventListener('pointerup', onCanvasPointerUp)
  renderer.domElement.addEventListener('dblclick', onCanvasDoubleClick)
  renderer.domElement.addEventListener('pointerleave', onCanvasPointerLeave)
  // On the parent in the capture phase so it runs before OrbitControls' wheel zoom.
  renderer.domElement.parentElement?.addEventListener('wheel', onViewportWheel, {
    capture: true,
    passive: false,
  })
  window.addEventListener('keydown', onWindowKeyChange)
  window.addEventListener('keyup', onWindowKeyChange)
  window.addEventListener('blur', onWindowBlur)
})

function vec3Near(a: Vec3, b: Vec3): boolean {
  return (
    Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3 && Math.abs(a[2] - b[2]) < 1e-3
  )
}

watch(
  () => props.parts,
  (parts) => syncPlacedParts(parts),
  { deep: true },
)

watch(
  () => [props.selectedPartId, props.selectedPartIds] as const,
  () => {
    for (const entry of partEntries.values()) refreshEntryOutline(entry)
    syncTransformControls()
  },
  { deep: true },
)

watch(
  () => props.models,
  (models) => syncSceneModels(models),
  { deep: true },
)

watch(
  () => props.selectedModelId,
  () => {
    for (const entry of sceneModelEntries.values()) {
      refreshSceneModelOutline(entry)
    }
    syncSceneModels(props.models)
    syncTransformControls()
  },
)

watch(
  () => props.highlightedPin,
  () => syncPinHighlight(),
  { deep: true },
)

watch(
  () => props.activeTool,
  (tool) => {
    if (tool !== 'wire') {
      setHoveredWirePin(null)
      clearDraftWireVisual()
    }
    syncTransformControls()
    updateCursor()
  },
)

watch(
  () => props.locked,
  (locked) => {
    if (locked) {
      setHoveredWirePin(null)
      clearDraftWireVisual()
    }
    syncTransformControls()
    updateCursor()
  },
)

watch(
  () => [props.wires, props.selectedWireId, props.highlightedWireIds] as const,
  () => syncWires(),
  { deep: true },
)

watch(
  () =>
    [props.selectedWireBendIndex, props.activeTool, props.locked, props.placing !== null] as const,
  () => syncWireHandles(),
)

watch(
  () => props.highlightedNetPins,
  () => syncNetPinHighlights(),
  { deep: true },
)

watch(
  () => [props.parts, props.wires] as const,
  () => {
    takenHolesCache = null
  },
)

watch(
  () => props.occupiedPinKeys,
  (keys) => {
    occupiedPinKeySet = new Set(keys)
    syncPinHighlight()
    updateCursor()
  },
  { deep: true },
)

watch(
  () => props.draftWire,
  () => syncDraftWireVisual(),
  { deep: true },
)

watch(
  () => props.zones,
  () => syncZones(),
  { deep: true },
)

watch(
  () => props.network,
  () => syncNetwork(),
  { deep: true },
)

/**
 * Path lines and waypoint dots only depend on these fields. The person's position changes every
 * simulation frame; rebuilding the path then created new materials (and new shader programs) per
 * frame, which cost about 15% of the frame time with the simulation running.
 */
function personPathSignature(people: readonly ViewportPersonItem[]): string {
  return JSON.stringify(
    people.map((p) => [p.id, p.waypoints, p.loopMode, p.visible, p.selected, p.isDrawingPath]),
  )
}
let lastPersonPathSignature = ''

watch(
  () => props.people,
  (people) => {
    syncPeople()
    const signature = personPathSignature(people)
    if (signature !== lastPersonPathSignature) {
      lastPersonPathSignature = signature
      syncPersonPaths()
    }
  },
  { deep: true },
)

watch(
  () => props.water,
  (water, before) => {
    waterView.update(water)
    if (water?.drawing?.from !== before?.drawing?.from) waterView.setDraft(null, null)
    if (!water?.drawing !== !before?.drawing) updateCursor()
  },
)

watch(() => props.fire, syncFire)
watch(
  () => props.dayNight,
  ({ hourOfDay, active }) => {
    fireView.setDaylight(computeDayNightLighting(hourOfDay, active).ambientIntensity / 0.7)
  },
  { immediate: true },
)

watch(
  () => props.drawingPathPersonId,
  (id) => {
    if (!id) pathPreviewCursor = null
    syncPersonPaths()
    updateCursor()
  },
)

watch(
  () => props.gridSnapM,
  () => {
    updateTransformSnap()
    if (props.placing) updateGhostPose()
  },
)

watch(
  () => props.mountTargets,
  () => {
    if (props.placing) updateGhostPose()
  },
)

watch(
  () => props.placing,
  (spec) => {
    if (spec) setHoveredPart(null)
    syncGhostModel(spec)
    updateGhostPose()
    syncTransformControls()
    updateCursor()
  },
  { deep: true },
)

watch(
  () => props.camera,
  (nextPose) => {
    const cam = activeCamera.value
    if (!cam || !controls || tween) return
    const curPos: Vec3 = [cam.position.x, cam.position.y, cam.position.z]
    const curTarget: Vec3 = [controls.target.x, controls.target.y, controls.target.z]
    if (!vec3Near(curPos, nextPose.position) || !vec3Near(curTarget, nextPose.target)) {
      applyPoseImmediate(nextPose)
    } else {
      activePreset = nextPose.preset
    }
  },
)

watch(
  () => props.cameraRequest,
  (req) => {
    if (!req || !activeCamera.value || !controls) return
    const cam = activeCamera.value
    const currentPos: Vec3 = [cam.position.x, cam.position.y, cam.position.z]
    const currentTarget: Vec3 = [controls.target.x, controls.target.y, controls.target.z]

    if (req.kind === 'preset') {
      startTween(getPresetPose(req.preset, currentTarget))
    } else if (req.kind === 'focus') {
      startTween(getFocusPose(req.target, currentPos, currentTarget, req.distanceM))
    } else if (req.kind === 'home') {
      startTween(getHomePose())
    }
  },
)

// --- Graphics quality (step 3.10): shadow map size, grid detail, far-part detail culling ---
function applyShadowMapSize() {
  const light = keyLight.value
  if (!light) return
  const size = props.graphics.shadowMapSize
  if (light.shadow.mapSize.x === size) return
  light.shadow.mapSize.set(size, size)
  light.shadow.map?.dispose()
  light.shadow.map = null
}

function applyGridDetail() {
  const uniform = gridMaterial.uniforms.uMinorStrength
  if (uniform) uniform.value = props.graphics.reducedGrid ? 0 : 1
}

const culledDetailMeshes = new Set<Object3D>()
let lastCullCheckMs = 0
const cullCamPos = new Vector3()
const cullPartPos = new Vector3()

function isSmallDetailMesh(obj: Object3D): boolean {
  const cached = obj.userData.cirkuSmallDetail as boolean | undefined
  if (cached !== undefined) return cached
  const geometry = (
    obj as {
      geometry?: { boundingSphere: { radius: number } | null; computeBoundingSphere(): void }
    }
  ).geometry
  let small = false
  if (geometry) {
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    const scale = obj.getWorldScale(cullPartPos).x
    small = (geometry.boundingSphere?.radius ?? 1) * scale < SMALL_DETAIL_RADIUS_M
  }
  obj.userData.cirkuSmallDetail = small
  return small
}

function restoreCulledDetail() {
  for (const obj of culledDetailMeshes) obj.visible = true
  culledDetailMeshes.clear()
}

function updateFarDetailCulling(nowMs: number) {
  if (!props.graphics.farDetailCulling) {
    if (culledDetailMeshes.size > 0) restoreCulledDetail()
    return
  }
  if (nowMs - lastCullCheckMs < 250) return
  lastCullCheckMs = nowMs
  const cam = activeCamera.value
  if (!cam) return
  cam.getWorldPosition(cullCamPos)
  for (const entry of partEntries.values()) {
    if (!entry.content || entry.contentOwned) continue
    entry.group.getWorldPosition(cullPartPos)
    const far = cullPartPos.distanceTo(cullCamPos) > FAR_DETAIL_DISTANCE_M
    entry.content.traverse((obj) => {
      if (!(obj as { isMesh?: boolean }).isMesh || !isSmallDetailMesh(obj)) return
      if (far && obj.visible) {
        obj.visible = false
        culledDetailMeshes.add(obj)
      } else if (!far && culledDetailMeshes.has(obj)) {
        obj.visible = true
        culledDetailMeshes.delete(obj)
      }
    })
  }
}

watch(
  () => props.graphics,
  () => {
    applyShadowMapSize()
    applyGridDetail()
    if (!props.graphics.farDetailCulling) restoreCulledDetail()
    waterView.setLowGraphics(props.graphics.level === 'low')
    fireView.setGraphics(props.graphics.level)
    syncWires()
  },
)
applyGridDetail()

// Smooth FPS reporting (every 500 ms) + camera tween, OrbitControls damping, & live pin badge projection.
let frameCount = 0
let fpsWindowStart = performance.now()
let lastBadgeDigest = ''
const badgeProjVec = new Vector3()

function projectFloatingBadges(cam: Object3D) {
  const badges = props.floatingBadges
  if (!badges || badges.length === 0) {
    if (lastBadgeDigest !== '') {
      lastBadgeDigest = ''
      emit('projectedBadges', [])
    }
    return
  }
  const rect = renderer.domElement.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return

  const projected: ViewportProjectedBadge[] = []
  let digest = ''
  for (const badge of badges) {
    const pos = resolvePinWorldPosition(badge.partInstanceId, badge.pinId)
    if (!pos) continue
    badgeProjVec.set(pos[0], pos[1] + 0.012, pos[2]).project(cam as PerspectiveCamera)
    if (badgeProjVec.z < -1 || badgeProjVec.z > 1) continue
    const sx = Math.round(((badgeProjVec.x + 1) / 2) * rect.width)
    const sy = Math.round(((-badgeProjVec.y + 1) / 2) * rect.height)
    projected.push({
      id: badge.id,
      text: badge.text,
      tone: badge.tone,
      title: badge.title,
      screenX: sx,
      screenY: sy,
    })
    digest += `${badge.id}:${badge.text}:${sx},${sy}|`
  }
  if (digest !== lastBadgeDigest) {
    lastBadgeDigest = digest
    emit('projectedBadges', projected)
  }
}

// --- Cameras (9.2, 9.5, 9.6; ADR-095/096) -------------------------------------------------------

/** View cone of the selected camera part, drawn so the user can aim it. */
const CAMERA_CONE_RANGE_M = 0.6
const cameraConeMaterial = new LineBasicMaterial({
  color: 0xf59e0b,
  transparent: true,
  opacity: 0.85,
  depthTest: false,
})
const cameraConeGeometry = new BufferGeometry()
const cameraCone = new LineSegments(cameraConeGeometry, cameraConeMaterial)
cameraCone.visible = false
cameraCone.renderOrder = 20
cameraCone.frustumCulled = false

function syncCameraCone() {
  const item = props.cameras.find((c) => c.id === props.selectedPartId)
  if (!item) {
    cameraCone.visible = false
    return
  }
  const pose = lensWorldPose(item.spec, item.placement)
  const seg = viewConeSegments(
    pose,
    item.fovDeg,
    item.mode.width / item.mode.height,
    CAMERA_CONE_RANGE_M,
  )
  cameraConeGeometry.setAttribute('position', new BufferAttribute(seg, 3))
  cameraConeGeometry.computeBoundingSphere()
  cameraCone.visible = true
}

/** Beam of the selected obstacle sensor: amber when clear, red when something is in front. */
const sensorBeamMaterial = new LineBasicMaterial({
  color: 0xf59e0b,
  transparent: true,
  opacity: 0.9,
  depthTest: false,
})
const sensorBeamGeometry = new BufferGeometry()
const sensorBeamLine = new LineSegments(sensorBeamGeometry, sensorBeamMaterial)
sensorBeamLine.visible = false
sensorBeamLine.renderOrder = 20
sensorBeamLine.frustumCulled = false

function syncSensorBeam() {
  const beam = props.sensorBeam
  sensorBeamLine.visible = beam !== null
  if (!beam) return
  const end = beam.origin.map((v, i) => v + beam.direction[i]! * beam.lengthM)
  sensorBeamGeometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([...beam.origin, ...end]), 3),
  )
  sensorBeamMaterial.color.set(beam.hit ? 0xdc2626 : 0xf59e0b)
}

const cameraRenderer = new CameraSceneRenderer(renderer as unknown as WebGLRenderer)
/** Things that are editor furniture, not part of the room: left out of a camera's picture. */
cameraRenderer.hide = () => {
  const hidden: Object3D[] = [
    cameraCone,
    sensorBeamLine,
    ghostRoot,
    holeGlowRoot,
    netPinsRoot,
    wireHandlesRoot,
    draftWireRoot,
    waterView.draftRoot,
    ...fireView.furniture(),
    zonesRoot,
    networkRoot,
    personPathsRoot,
    pinHighlightMarker,
    groupPivot,
  ]
  if (transformControls) hidden.push(transformControls.getHelper())
  for (const child of scene.value.children) {
    if ((child as Mesh).material === gridMaterial) hidden.push(child)
  }
  return hidden
}
/** Preview frames for the Camera panel, on the viewport clock and capped by the graphics level. */
const previewPump = new CameraFramePump(cameraRenderer, (id, frame) =>
  emit('cameraFrame', id, frame),
)
/** Frames the simulation asked for: rate-limited by simulated time, never the wall clock. */
let lockstepFrame: RenderedCameraFrame | null = null
const lockstepPump = new CameraFramePump(cameraRenderer, (_id, frame) => {
  lockstepFrame = frame
})
const lastLockstepFrame = new Map<string, RenderedCameraFrame>()
let cameraBackoffUntil = 0

function pumpEntry(item: ViewportCameraItem, mode = item.mode): CameraPumpEntry {
  return {
    cameraId: item.id,
    spec: item.spec,
    placement: item.placement,
    fovDeg: item.fovDeg,
    mode,
  }
}

/** Renders the cameras the Camera panel shows; cheap: only those, capped, and it backs off when slow. */
function tickCameraPreviews(now: number) {
  if (now < cameraBackoffUntil) return
  const entries = props.cameras.filter((c) => c.preview).map((c) => pumpEntry(c))
  if (entries.length === 0) return
  previewPump.level = props.graphics.level
  try {
    previewPump.tick(scene.value, entries, now)
  } catch {
    cameraBackoffUntil = now + 2000 // e.g. a lost WebGL context: never break the main render
    return
  }
  // A camera render that eats the frame budget is slowed down so the 3D view stays smooth.
  const spent = performance.now() - now
  if (spent > 12) cameraBackoffUntil = now + 250
}

/**
 * The picture a camera sees at a simulated time (lockstep, 9.6): the simulation asks, this renders
 * from the lens pose of that moment, at the requested size on every graphics level.
 */
function renderCameraFrame(req: ViewportCameraRequest3D): RenderedCameraFrame | null {
  const item = props.cameras.find((c) => c.id === req.cameraId)
  if (!item) return null
  // The simulation never reads the graphics level (results are the same on every level): frames
  // the firmware asks for are rendered at the size it asked for, only the preview is capped.
  lockstepPump.level = 'high'
  lockstepFrame = null
  try {
    lockstepPump.tick(
      scene.value,
      [pumpEntry(item, { width: req.width, height: req.height, fps: 1000 })],
      req.timeNs / 1e6,
    )
  } catch {
    return lastLockstepFrame.get(req.cameraId) ?? null
  }
  if (lockstepFrame) lastLockstepFrame.set(req.cameraId, lockstepFrame)
  return lastLockstepFrame.get(req.cameraId) ?? null
}

watch(() => [props.cameras, props.selectedPartId] as const, syncCameraCone)
watch(() => props.sensorBeam, syncSensorBeam)
watch(
  () => props.cameras.length,
  () => {
    previewPump.reset()
    lockstepPump.reset()
    lastLockstepFrame.clear()
  },
)

let lastSpinMs = performance.now()

const { off } = onBeforeRender(() => {
  const now = performance.now()
  const dtS = Math.min(0.1, (now - lastSpinMs) / 1000)
  spinMotors(dtS)
  waterView.tick(dtS, controls?.target ?? null)
  fireView.tick(dtS)
  lastSpinMs = now
  frameCount++
  updateFarDetailCulling(now)
  stepSeatSlides(now)
  tickCameraPreviews(now)
  const elapsedMs = now - fpsWindowStart
  if (elapsedMs >= 500) {
    emit('fps', (frameCount * 1000) / elapsedMs)
    frameCount = 0
    fpsWindowStart = now
  }

  const cam = activeCamera.value
  if (!cam || !controls) return

  if (tween) {
    const progress = (now - tween.startTime) / tween.durationMs
    const eased = easeOutCubic(progress)
    const pos = lerpVec3(tween.fromPos, tween.toPos, eased)
    const tgt = lerpVec3(tween.fromTarget, tween.toTarget, eased)
    cam.position.set(pos[0], pos[1], pos[2])
    controls.target.set(tgt[0], tgt[1], tgt[2])

    if (progress >= 1) {
      const finishedPreset = tween.targetPreset
      tween = null
      activePreset = finishedPreset
      controls.update()
      emitCurrentCamera(finishedPreset)
    } else {
      controls.update()
    }
  } else {
    controls.update()
  }

  projectFloatingBadges(cam)
})

onBeforeUnmount(() => {
  flushCameraSave()
  off()
  clearMountHighlight()
  bendHandleGeometry.dispose()
  bendHandleRingGeometry.dispose()
  bendHandleMaterial.dispose()
  bendHandleActiveMaterial.dispose()
  bendHandleRingMaterial.dispose()
  renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown, { capture: true })
  renderer.domElement.removeEventListener('pointermove', onCanvasPointerMove)
  renderer.domElement.removeEventListener('pointerup', onCanvasPointerUp)
  renderer.domElement.removeEventListener('dblclick', onCanvasDoubleClick)
  window.removeEventListener('pointermove', onWindowBendDragMove)
  window.removeEventListener('pointerup', onWindowBendDragUp)
  window.removeEventListener('pointercancel', onWindowBendDragUp)
  renderer.domElement.removeEventListener('pointerleave', onCanvasPointerLeave)
  renderer.domElement.parentElement?.removeEventListener('wheel', onViewportWheel, {
    capture: true,
  })
  window.removeEventListener('pointermove', onWindowSlideMove)
  window.removeEventListener('pointerup', onWindowSlideUp)
  window.removeEventListener('pointercancel', onWindowSlideUp)
  window.removeEventListener('pointermove', onWindowWorldDragMove)
  window.removeEventListener('pointerup', onWindowWorldDragUp)
  window.removeEventListener('pointercancel', onWindowWorldDragUp)
  window.removeEventListener('pointerup', onWindowButtonRelease)
  window.removeEventListener('pointercancel', onWindowButtonRelease)
  window.removeEventListener('pointerup', onWindowControlRelease)
  window.removeEventListener('pointercancel', onWindowControlRelease)
  window.removeEventListener('pointermove', onWindowPotMove)
  window.removeEventListener('pointerup', onWindowPotUp)
  window.removeEventListener('pointercancel', onWindowPotUp)
  window.removeEventListener('keydown', onWindowKeyChange)
  window.removeEventListener('keyup', onWindowKeyChange)
  window.removeEventListener('blur', onWindowBlur)

  resizeObserver?.disconnect()
  resizeObserver = null

  if (transformControls) {
    transformControls.detach()
    scene.value.remove(transformControls.getHelper())
    transformControls.dispose()
    transformControls = null
  }
  controls?.dispose()
  controls = null

  clearWireMeshes()
  scene.value.remove(wiresRoot)

  clearDraftWireVisual()
  scene.value.remove(draftWireRoot)

  clearNetPinHighlights()
  scene.value.remove(netPinsRoot)

  clearGhostVisuals()
  scene.value.remove(ghostRoot)
  scene.value.remove(holeGlowRoot)
  holeGlowGeometry.dispose()
  holeGlowMaterials.ok.dispose()
  holeGlowMaterials.warn.dispose()
  seatSlides.clear()

  clearZonesVisuals()
  scene.value.remove(zonesRoot)
  scene.value.remove(networkRoot)

  clearPeopleVisuals()
  scene.value.remove(peopleRoot)

  clearPersonPathVisuals()
  scene.value.remove(personPathsRoot)

  onWindowItemDragUp()
  scene.value.remove(waterView.root)
  scene.value.remove(waterView.draftRoot)
  waterView.dispose()
  scene.value.remove(fireView.root)
  fireView.dispose()

  for (const entry of sceneModelEntries.values()) {
    clearSceneModelOutline(entry)
    while (entry.mountsGroup.children.length > 0) {
      const child = entry.mountsGroup.children[0]!
      entry.mountsGroup.remove(child)
      if (child instanceof Group) disposeOwnedVisual(child)
    }
  }
  sceneModelEntries.clear()
  scene.value.remove(modelsRoot)

  scene.value.remove(pinHighlightMarker)
  onWindowCardUp()
  scene.value.remove(sensorBeamLine)
  sensorBeamGeometry.dispose()
  sensorBeamMaterial.dispose()
  scene.value.remove(cameraCone)
  cameraConeGeometry.dispose()
  cameraConeMaterial.dispose()
  cameraRenderer.dispose()
  disposeOwnedVisual(pinHighlightMarker)

  for (const entry of partEntries.values()) {
    clearEntryOutline(entry)
    clearEntryOverrideMaterials(entry)
    if (entry.content && entry.contentOwned) {
      disposeOwnedVisual(entry.content)
    }
  }
  partEntries.clear()
  scene.value.remove(partsRoot)

  gridGeometry.dispose()
  gridMaterial.dispose()
  shadowPlaneGeometry.dispose()
  shadowPlaneMaterial.dispose()
})

/**
 * Renders one frame and returns a small PNG of the view (cloud project thumbnails, step 4.4).
 * Reading right after render works without preserveDrawingBuffer.
 */
async function captureThumbnail(width = 480, height = 300): Promise<Blob | null> {
  const cam = activeCamera.value
  if (!cam) return null
  renderer.render(scene.value, cam)
  const source = renderer.domElement
  if (!source.width || !source.height) return null
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const ctx = out.getContext('2d')
  if (!ctx) return null
  const scale = Math.max(width / source.width, height / source.height)
  const w = source.width * scale
  const h = source.height * scale
  ctx.drawImage(source, (width - w) / 2, (height - h) / 2, w, h)
  return new Promise((resolve) => out.toBlob(resolve, 'image/png'))
}

defineExpose({
  resolveCenterDropPosition,
  captureThumbnail,
  renderCameraFrame,
})
</script>

<template>
  <TresPerspectiveCamera :position="camera.position" :fov="45" :near="0.005" :far="80" />

  <!-- Soft ambient + sky/ground fill + directional key light driven by Day/Night cycle -->
  <TresAmbientLight :intensity="sceneLighting.ambientIntensity" />
  <TresHemisphereLight
    :args="[sceneLighting.hemiSkyColor, sceneLighting.hemiGroundColor, sceneLighting.hemiIntensity]"
  />
  <TresDirectionalLight
    ref="keyLight"
    :position="sceneLighting.sunPosition"
    :color="sceneLighting.sunColor"
    :intensity="sceneLighting.sunIntensity"
    :cast-shadow="graphics.shadows"
    :shadow-camera-near="0.1"
    :shadow-camera-far="12"
    :shadow-camera-left="-2.5"
    :shadow-camera-right="2.5"
    :shadow-camera-top="2.5"
    :shadow-camera-bottom="-2.5"
    :shadow-bias="-0.0005"
  />

  <!-- Metric 1 cm grid floor fading with distance -->
  <TresMesh
    :geometry="gridGeometry"
    :material="gridMaterial"
    :rotation="[-Math.PI / 2, 0, 0]"
    :position="[0, 0, 0]"
  />

  <!-- Shadow catcher directly beneath the grid -->
  <TresMesh
    :geometry="shadowPlaneGeometry"
    :material="shadowPlaneMaterial"
    :rotation="[-Math.PI / 2, 0, 0]"
    :position="[0, -0.0003, 0]"
    receive-shadow
  />
</template>
