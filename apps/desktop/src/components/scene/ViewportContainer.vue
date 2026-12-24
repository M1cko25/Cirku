<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  CirkuViewport,
  detectModelFormat,
  type PartTransform,
  type SceneCameraPose,
  type ScreenRect,
  type SelectMode,
  type Vec3,
  type ViewportDayNightState,
  type ViewportMountHit,
  type ViewportCameraItem,
  type ViewportControlHover,
  type ViewportPartItem,
  type ViewportSensorBeam,
  type ViewportPersonItem,
  type ViewportPinHighlight,
  type ViewportPinPick,
  type ViewportPlacingSpec,
  type ViewportSceneModelItem,
  type ViewportProjectedBadge,
  type SnapPreview,
  type ViewportFire,
  type ViewportWater,
  type ViewportWireItem,
  type ViewportZoneItem,
} from '@cirku/scene'
import Breadboard2DView from '@/components/scene/Breadboard2DView.vue'
import DashboardView from '@/components/dashboard/DashboardView.vue'
import ViewportCameraBar from '@/components/scene/ViewportCameraBar.vue'
import ViewportHintBar from '@/components/scene/ViewportHintBar.vue'
import KnobSlider from '@/components/scene/KnobSlider.vue'
import ViewportToolbar from '@/components/scene/ViewportToolbar.vue'
import { RFID_CARD_PART_IDS } from '@cirku/parts'
import { controlSourcePartId } from '@cirku/parts/sdk'
import { irObstacleBeam, irObstacleRange } from '@cirku/parts/behaviours'
import {
  hoseProblem,
  movingModelIds,
  resolveMovingObject,
  fireBoxes,
  type PartInstance,
  type Transform,
  type WaterEnd,
} from '@cirku/project-format'
import { isBenchSupplyManifest } from '@cirku/sim-core'
import { buildBenchSupplyViewState, turnBenchSupplyKnob } from '@/services/benchSupply'
import { createAddPartPayload } from '@/services/partPlacement'
import { viewportLiveState } from '@/services/viewportVisuals'
import { viewportControlState } from '@/services/partControlsView'
import { describeLogicPinById } from '@/services/logicIcView'
import { buildMoveSteps } from '@/services/selectionActions'
import { computeMountTargets, mountLinksOf } from '@/services/mountTargets'
import { getCatalogPart, getEffectiveManifestCatalog } from '@/services/partsCatalog'
import {
  buildProjectNetsSummary,
  countSignalWires,
  getOccupiedPinKeys,
  getWirePinInteractionState,
  isPinOccupied,
  pickAutoWireColor,
} from '@/services/wireService'
import { setViewportCapture } from '@/services/viewportCapture'
import { useNetworkOverlay } from '@/composables/useNetworkOverlay'
import { useEditorStore, type SplitRightPane } from '@/stores/editor'
import { useCameraStore } from '@/stores/camera'
import { useGraphicsStore } from '@/stores/graphics'
import CameraPopout from '@/components/camera/CameraPopout.vue'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import { useToastsStore } from '@/stores/toasts'

const projectStore = useProjectStore()
const networkOverlay = useNetworkOverlay()
const editorStore = useEditorStore()
const simStore = useSimulationStore()
const graphicsStore = useGraphicsStore()
const cameraStore = useCameraStore()
const toastsStore = useToastsStore()

function onFps(fps: number) {
  editorStore.setFps(fps)
  // Auto graphics only reacts while the window is visible (hidden tabs report throttled fps).
  graphicsStore.reportFps(fps, performance.now(), !document.hidden)
}

const containerRef = ref<HTMLElement | null>(null)
const viewportRef = ref<InstanceType<typeof CirkuViewport> | null>(null)

// Cloud thumbnails (step 4.4) are grabbed from the 3D view after a sync.
onMounted(() => {
  setViewportCapture(
    (width, height) => viewportRef.value?.captureThumbnail(width, height) ?? Promise.resolve(null),
  )
})
onBeforeUnmount(() => setViewportCapture(null))
const isFileDragOver = ref(false)
const splitRightOptions: readonly { value: SplitRightPane; label: string }[] = [
  { value: 'breadboard', label: 'Breadboard' },
  { value: 'dashboard', label: 'Dashboard' },
]
const projectedBadges = ref<ViewportProjectedBadge[]>([])

/** Height of a card held on a reader, above the reader's own position. */
const CARD_ON_READER_M = 0.012

/** Where an RFID card is while running, when that is not its place in the project. */
function rfidCardPosition(part: PartInstance): Vec3 | null {
  if (!simStore.isLive || !RFID_CARD_PART_IDS.has(part.partId)) return null
  const hold = simStore.getRfidHold(part.id)
  const reader = hold && projectStore.parts.find((p) => p.id === hold.readerId)
  if (reader) {
    const [x, y, z] = reader.transform.position
    return [x, y + CARD_ON_READER_M, z]
  }
  const moved = simStore.rfidCardPositions[part.id]
  return moved ? [moved[0], moved[1], moved[2]] : null
}

/** Beam of the selected IR obstacle sensor: up to its range, or to what it sees while running. */
const sensorBeam = computed<ViewportSensorBeam | null>(() => {
  const part = projectStore.parts.find((p) => p.id === editorStore.selectedPartId)
  if (part?.partId !== 'ir_obstacle') return null
  const live = editorStore.liveTransform
  const { position, rotation } = live?.partId === part.id ? live.transform : part.transform
  const { origin, direction } = irObstacleBeam(position, rotation)
  const { maxM } = irObstacleRange({
    ...getCatalogPart(part.partId)?.properties,
    ...part.properties,
  })
  const readings = simStore.isLive
    ? (simStore.partVisualByPartId[part.id] as { readings?: Record<string, unknown> } | undefined)
        ?.readings
    : undefined
  const distanceM = Number(readings?.distanceM ?? -1)
  return {
    partId: part.id,
    origin: [origin[0], origin[1], origin[2]],
    direction: [direction[0], direction[1], direction[2]],
    lengthM: distanceM >= 0 ? distanceM : maxM,
    hit: readings?.obstacle === true,
  }
})

/** Slider opened by clicking a screw or potentiometer in 3D. */
const openKnob = ref<{ partId: string; knobId: string; left: number; top: number } | null>(null)
const openKnobPart = computed(
  () => projectStore.parts.find((p) => p.id === openKnob.value?.partId) ?? null,
)
const knobPreview = ref<{ partId: string; id: string; value: number } | null>(null)
const controlHover = ref<ViewportControlHover | null>(null)
const controlReaders = { trimmer: simStore.getTrimmerValue, controls: simStore.getControlValues }

function onKnobClick(partId: string, knobId: string, screenX: number, screenY: number) {
  controlHover.value = null
  const el = containerRef.value?.querySelector('[data-testid="viewport-3d"]')
  // Above and beside the screw, so it stays in sight while it turns; w-52 is 208 px wide.
  const maxLeft = Math.max(8, (el?.clientWidth ?? 800) - 216)
  const maxTop = Math.max(8, (el?.clientHeight ?? 500) - 72)
  openKnob.value = {
    partId,
    knobId,
    left: Math.round(Math.min(screenX + 18, maxLeft)),
    top: Math.round(Math.min(Math.max(8, screenY - 84), maxTop)),
  }
}

function onKnobPreview(value: number | null) {
  const open = openKnob.value
  knobPreview.value =
    open && value !== null ? { partId: open.partId, id: open.knobId, value } : null
}

/** A button is held as long as the pointer; a switch flips; a tap spot takes the chosen object. */
function onControlPress(partInstanceId: string, controlId: string, pressed: boolean) {
  const part = projectStore.parts.find((p) => p.id === partInstanceId)
  const control = part
    ? getEffectiveManifestCatalog()
        .get(part.partId)
        ?.controls?.find((c) => c.id === controlId)
    : undefined
  if (!part || !control) return
  if (control.kind === 'button') {
    void simStore.setControl(part.id, controlId, pressed)
  } else if (pressed && control.kind === 'switch') {
    void simStore.setControl(
      part.id,
      controlId,
      simStore.getControlValues(part)[controlId] !== true,
    )
  } else if (pressed && control.kind === 'tap') {
    void simStore.tapControl(part.id, controlId, simStore.getTapObject(part.id, control))
  }
}

const viewportParts = computed<ViewportPartItem[]>(() => {
  const manifests = getEffectiveManifestCatalog()
  return projectStore.parts.map((part) => {
    const catalog = getCatalogPart(part.partId)
    const rawColor = Object.hasOwn(part.properties, 'color')
      ? part.properties.color
      : catalog?.properties.color
    const visual = simStore.partVisualByPartId[part.id]
    return {
      id: part.id,
      partId: part.partId,
      name: part.name,
      category: catalog?.category,
      modelUrl: catalog?.modelUrl,
      ledColor: typeof rawColor === 'string' ? rawColor : undefined,
      ledBrightness: simStore.ledBrightnessByPartId[part.id] ?? 0,
      boardLeds: simStore.boardLedsByPartId[part.id],
      ...viewportLiveState(visual, simStore.isLive),
      pressed: simStore.pressedButtonIds.has(part.id),
      potRatio: simStore.getPotRatio(part.id),
      switchPosition: simStore.getSwitchPosition(part.id),
      dipState: simStore.getDipState(part.id),
      pressedKeypadKeys: simStore.getPressedKeypadKeys(part.id),
      touchLit:
        controlSourcePartId(part.partId, manifests.get(part.partId)) === 'touch_ttp223' &&
        simStore.isLive &&
        simStore.touchedPartIds.has(part.id) &&
        simStore.livePinReadingsByPartId[part.id]?.IO !== undefined &&
        simStore.livePinReadingsByPartId[part.id]?.IO?.tone !== 'floating',
      pressedIrKey: simStore.pressedIrKeyByPartId[part.id] ?? null,
      ...viewportControlState(part, manifests.get(part.partId), controlReaders, knobPreview.value),
      benchSupply: isBenchSupplyManifest(getEffectiveManifestCatalog().get(part.partId))
        ? buildBenchSupplyViewState(
            simStore.getBenchSupplySettings(part),
            simStore.benchSupplyById[part.id],
          )
        : undefined,
      position: rfidCardPosition(part) ?? part.transform.position,
      rotation: part.transform.rotation,
      scale: part.transform.scale,
      visible: !editorStore.isPartHidden(part.id),
    }
  })
})

/** Camera parts for the viewport: view cone while selected, preview of the one the panel shows (9.5). */
const viewportCameras = computed<ViewportCameraItem[]>(() => {
  const catalog = getEffectiveManifestCatalog()
  return cameraStore.cameras.flatMap((cam) => {
    const part = projectStore.parts.find((p) => p.id === cam.id)
    const spec = part ? catalog.get(part.partId)?.camera : undefined
    if (!part || !spec) return []
    return [
      {
        id: cam.id,
        spec,
        placement: {
          position: part.transform.position,
          rotation: part.transform.rotation,
          scale: part.transform.scale,
        },
        fovDeg: cam.fovDeg,
        mode: cam.mode,
        // Webcam and file pictures come from their own feed, not from the 3D scene.
        preview: cameraStore.previewId === cam.id && cam.source === 'scene',
      },
    ]
  })
})

function onCameraPreviewFrame(
  cameraId: string,
  frame: { width: number; height: number; data: Uint8Array },
) {
  cameraStore.setFrame(cameraId, frame)
}

// The simulation asks for the picture a 3D-scene camera sees at a simulated time (lockstep, 9.6).
onMounted(() => {
  simStore.setCameraRequestHandler((req) => {
    const frame = viewportRef.value?.renderCameraFrame(req) ?? null
    if (!frame) return null
    cameraStore.onLockstepFrame(req, frame)
    // The cached frame stays here (a worker transfer would empty it): hand out a copy.
    return { width: frame.width, height: frame.height, data: frame.data.slice() }
  })
})
onBeforeUnmount(() => simStore.setCameraRequestHandler(null))

const viewportWires = computed<ViewportWireItem[]>(() =>
  projectStore.wires.map((wire) => ({
    id: wire.id,
    from: wire.from,
    to: wire.to,
    color: wire.color,
    style: wire.style ?? 'curved',
    bends3d: wire.bends3d ?? [],
    endA: wire.endA,
    endB: wire.endB,
    bendCorner: wire.bendCorner,
  })),
)

/** Imported models that stand still; the file of a moving object is drawn with that object. */
const sceneryModelList = computed(() => {
  const moving = movingModelIds(projectStore.environment.people)
  return (projectStore.sceneModels ?? []).filter((m) => !moving.has(m.id))
})
const viewportModels = computed<ViewportSceneModelItem[]>(() =>
  sceneryModelList.value.map((model) => ({
    id: model.id,
    name: model.name,
    glbBase64: model.glbBase64,
    position: model.transform.position,
    rotation: model.transform.rotation,
    scale: model.transform.scale,
    visible: model.visible,
    locked: model.locked,
    role: model.role,
    surfaces: model.setup?.surfaces,
    mountPoints: model.setup?.mountPoints,
    movingParts: model.setup?.movingParts,
  })),
)

function onModelTransformCommit(id: string, transform: PartTransform) {
  projectStore.run('update_model', { id, transform })
}

function onViewportDragOver(event: DragEvent) {
  if (!event.dataTransfer?.types.includes('Files')) return
  event.preventDefault()
  isFileDragOver.value = true
}

function onViewportDragLeave(event: DragEvent) {
  if (event.currentTarget === event.target) {
    isFileDragOver.value = false
  }
}

async function onViewportDrop(event: DragEvent) {
  isFileDragOver.value = false
  const files = event.dataTransfer?.files
  if (!files || files.length === 0) return
  const modelFile = Array.from(files).find((f) => detectModelFormat(f.name) !== null)
  if (!modelFile) return
  event.preventDefault()
  const buf = await modelFile.arrayBuffer()
  editorStore.openModelImport({
    fileName: modelFile.name,
    bytes: new Uint8Array(buf),
  })
}

const viewportDayNight = computed<ViewportDayNightState>(() => ({
  hourOfDay: simStore.currentHourOfDay,
  active: simStore.isDayNightVisualActive,
}))

const viewportZones = computed<ViewportZoneItem[]>(() => {
  const result: ViewportZoneItem[] = []
  for (const z of projectStore.environment.zones ?? []) {
    if (z.shape.kind !== 'box') continue
    result.push({
      id: z.id,
      name: z.name,
      min: z.shape.min,
      max: z.shape.max,
      selected: editorStore.selectedZoneId === z.id,
      enabled: z.enabled !== false,
    })
  }
  return result
})

/** Look of each moving object: only changes with the project, not with every simulated frame. */
const movingLooks = computed(() => {
  const models = projectStore.sceneModels ?? []
  return new Map(
    (projectStore.environment.people ?? []).map((p) => {
      const { kind, shape } = resolveMovingObject(p, models)
      const glbBase64 =
        kind === 'model' ? models.find((m) => m.id === p.modelId)?.glbBase64 : undefined
      return [p.id, { kind, shape, modelId: p.modelId, glbBase64 }] as const
    }),
  )
})

const viewportPeople = computed<ViewportPersonItem[]>(() => {
  const evaluatedById = new Map(simStore.evaluatedPeople.map((p) => [p.id, p]))
  return (projectStore.environment.people ?? []).map((p) => {
    const state = evaluatedById.get(p.id)
    const fallbackPos = p.waypoints[0] ?? ([0, 0, 1] as Vec3)
    return {
      id: p.id,
      name: p.name,
      ...movingLooks.value.get(p.id),
      rolledM: state?.rolledM ?? 0,
      position: state ? [...state.position] : [...fallbackPos],
      yawRad: state ? state.yawRad : 0,
      waypoints: p.waypoints,
      loopMode: p.loopMode,
      visible: p.visible,
      selected: editorStore.selectedPersonId === p.id,
      isDrawingPath: editorStore.drawingPathPersonId === p.id,
    }
  })
})

function onZoneResizeCommit(zoneId: string, min: Vec3, max: Vec3) {
  projectStore.run('update_zone', {
    id: zoneId,
    shape: { kind: 'box', min, max },
  })
}

function onPersonSelect(personId: string) {
  editorStore.selectPerson(personId)
  if (editorStore.activeLeftTab !== 'world') {
    editorStore.selectLeftTab('world')
  }
}

/** Tanks, plant pots, taps, hoses and rain (Water Simulation v1). */
const viewportWater = computed<ViewportWater | null>(() => {
  const water = projectStore.project.environment.water
  if (!water && !editorStore.drawingHose) return null
  return {
    items: water?.items ?? [],
    hoses: water?.hoses ?? [],
    rain: water?.rain ?? 'off',
    state: simStore.isLive ? simStore.waterState : null,
    paused: !simStore.isRunning,
    selectedItemId: editorStore.selectedWaterItemId,
    selectedHoseId: editorStore.selectedHoseId,
    drawing: editorStore.drawingHose,
  }
})

/** Boxes and models fire can spread to. Moving a part or a wire does not make new ones. */
const viewportFireBoxes = computed(() => {
  const { environment, scene } = projectStore.project
  return fireBoxes({ environment, scene })
})

/** Candles, fires, smoke and burnable things (Fire and Smoke Simulation v1). */
const viewportFire = computed<ViewportFire | null>(() => {
  const fire = projectStore.project.environment.fire
  const boxes = viewportFireBoxes.value
  if (!fire?.items?.length && boxes.length === 0) return null
  return {
    items: fire?.items ?? [],
    boxes,
    roomM: fire?.roomM,
    state: simStore.isLive ? simStore.fireState : null,
    paused: !simStore.isRunning,
    selectedItemId: editorStore.selectedFireItemId,
  }
})

function onFireItemSelect(itemId: string) {
  editorStore.selectFireItem(itemId)
  showWorldTab()
}

function onFireItemMove(itemId: string, position: Vec3) {
  projectStore.run('update_fire_item', { id: itemId, position })
}

function showWorldTab() {
  if (editorStore.activeLeftTab !== 'world') editorStore.selectLeftTab('world')
}

function onWaterItemSelect(itemId: string) {
  editorStore.selectWaterItem(itemId)
  showWorldTab()
}

function onWaterHoseSelect(hoseId: string) {
  editorStore.selectHose(hoseId)
  showWorldTab()
}

function onWaterItemMove(itemId: string, position: Vec3) {
  projectStore.run('update_water_item', { id: itemId, position })
}

/** First click picks where the hose starts, the second one where it ends. */
function onWaterHosePick(end: WaterEnd) {
  const from = editorStore.drawingHose?.from
  const { items = [], hoses = [] } = projectStore.project.environment.water ?? {}
  const parts = projectStore.project.parts
  // A floor end is always allowed, so only the start is checked on the first click.
  const problem = hoseProblem(
    from ? { from, to: end } : { from: end, to: { kind: 'floor', position: [0, 0, 0] } },
    items,
    parts,
    hoses,
  )
  if (problem) {
    toastsStore.show(problem, 'info')
    return
  }
  if (!from) {
    editorStore.startDrawingHose(end)
    return
  }
  projectStore.run('add_hose', { from, to: end })
  editorStore.stopDrawingHose()
}

const hoseHint = computed(() => {
  const drawing = editorStore.drawingHose
  if (!drawing) return null
  return drawing.from
    ? 'Click a tank, a plant pot, a valve, a flow sensor or the floor · Esc to cancel'
    : 'Click a pump, a tap, a valve or a tank to start the hose · Esc to cancel'
})

function onPersonWaypointAdd(personId: string, point: Vec3) {
  const person = (projectStore.project.environment.people ?? []).find((p) => p.id === personId)
  if (!person) return
  projectStore.run('update_moving_object', {
    id: personId,
    waypoints: [...person.waypoints, point],
  })
}

function onPersonWaypointMove(personId: string, index: number, point: Vec3) {
  const person = (projectStore.project.environment.people ?? []).find((p) => p.id === personId)
  if (!person || index < 0 || index >= person.waypoints.length) return
  const next = person.waypoints.map((w, idx) => (idx === index ? point : w))
  projectStore.run('update_moving_object', {
    id: personId,
    waypoints: next,
  })
}

function onPersonWaypointDelete(personId: string, index: number) {
  const person = (projectStore.project.environment.people ?? []).find((p) => p.id === personId)
  if (!person || person.waypoints.length <= 1 || index < 0 || index >= person.waypoints.length) {
    return
  }
  const next = person.waypoints.filter((_, idx) => idx !== index)
  projectStore.run('update_moving_object', {
    id: personId,
    waypoints: next,
  })
}

const projectNets = computed(() => buildProjectNetsSummary(projectStore.circuit))

const activeHighlightedNet = computed(() =>
  editorStore.highlightedNetId
    ? (projectNets.value.find((n) => n.id === editorStore.highlightedNetId) ?? null)
    : null,
)

const highlightedWireIds = computed<readonly string[]>(
  () => activeHighlightedNet.value?.wireIds ?? [],
)

const highlightedNetPins = computed<readonly ViewportPinHighlight[]>(
  () => activeHighlightedNet.value?.pins ?? [],
)

const occupiedPinKeys = computed<readonly string[]>(() => [
  ...getOccupiedPinKeys(projectStore.circuit),
])

const hoveredPinTooltip = computed(() => {
  const pick = editorStore.hoveredWirePin
  if (!pick) return null
  const interaction = getWirePinInteractionState(projectStore.project, {
    partInstanceId: pick.partInstanceId,
    pinId: pick.pinId,
  })
  // Logic chips: the same voltage / level line the inspector shows (Phase 9 UI v1, section A).
  const hoveredPart = projectStore.project.parts.find((p) => p.id === pick.partInstanceId)
  const logicVisual = simStore.partVisualByPartId[pick.partInstanceId]
  const level = hoveredPart
    ? describeLogicPinById(
        getEffectiveManifestCatalog().get(hoveredPart.partId),
        pick.pinId,
        logicVisual?.kind === 'logic' ? logicVisual : undefined,
      )
    : null
  const el = containerRef.value
  const maxW = el ? el.clientWidth : 800
  const maxH = el ? el.clientHeight : 500
  const left = Math.min(Math.max(pick.screenX + 14, 12), Math.max(12, maxW - 320))
  const top = Math.min(Math.max(pick.screenY - 46, 12), Math.max(12, maxH - 56))
  return {
    ...interaction.tooltip,
    level,
    occupied: interaction.occupied,
    style: { left: `${Math.round(left)}px`, top: `${Math.round(top)}px` },
  }
})

const localPlacingPointer = computed<{
  x: number
  y: number
  width: number
  height: number
} | null>(() => {
  const p = editorStore.placing
  const el = containerRef.value
  if (!p || !el) return null
  const rect = el.getBoundingClientRect()
  const x = p.clientX - rect.left
  const y = p.clientY - rect.top
  if (x < 0 || y < 0 || x > rect.width || y > rect.height) return null
  return { x, y, width: rect.width, height: rect.height }
})

const placingCatalogPart = computed(() =>
  editorStore.placing ? (getCatalogPart(editorStore.placing.partId) ?? null) : null,
)

const viewportPlacing = computed<ViewportPlacingSpec | null>(() => {
  const p = editorStore.placing
  if (!p) return null
  const catalog = placingCatalogPart.value
  const pointer = localPlacingPointer.value
  return {
    partId: p.partId,
    name: catalog?.displayName ?? p.partId,
    category: catalog?.category,
    modelUrl: catalog?.modelUrl,
    rotationY: p.rotationY,
    pointer: pointer ? { x: pointer.x, y: pointer.y } : null,
    freeSnap: p.freeSnap,
  }
})

const placingTooltipStyle = computed<Record<string, string> | null>(() => {
  const ptr = localPlacingPointer.value
  if (!ptr || !editorStore.placing) return null
  const left = Math.min(Math.max(ptr.x + 16, 12), Math.max(12, ptr.width - 340))
  const top = Math.min(Math.max(ptr.y - 44, 12), Math.max(12, ptr.height - 48))
  return {
    left: `${Math.round(left)}px`,
    top: `${Math.round(top)}px`,
  }
})

const countsLabel = computed(() => {
  const partCount = projectStore.project.parts.length
  const wireCount = projectStore.project.wires.length
  const partsText = `${partCount} ${partCount === 1 ? 'part' : 'parts'}`
  const wiresText = `${wireCount} ${wireCount === 1 ? 'wire' : 'wires'}`
  return `${partsText} · ${wiresText}`
})

function onCameraChange(pose: SceneCameraPose) {
  projectStore.setCamera(pose)
}

function onPartTransformPreview(id: string, transform: PartTransform) {
  editorStore.setLiveTransform(id, transform)
}

function onPartTransformCommit(id: string, transform: PartTransform) {
  const part = projectStore.project.parts.find((p) => p.id === id)
  if (part?.mount && !part.mount.ribbon) {
    // Dragging a mounted board off its host (Alt held) lifts it off where it was let go.
    projectStore.run('unmount_part', { id, transform })
  } else {
    projectStore.run('move_part', { id, transform })
  }
  editorStore.clearLiveTransform()
}

function onPartTransformEnd() {
  editorStore.clearLiveTransform()
}

/** A leg was dropped into a hole that already has a wire or a leg: the part went back. */
function onMoveRefused(message: string) {
  toastsStore.show(message, 'error', 5000)
}

/** Move or Rotate of several parts: ONE batch, so one Ctrl+Z undoes the whole group. */
function onPartsTransformCommit(items: { id: string; transform: PartTransform }[]) {
  // A mounted board travels with its host: it is skipped here.
  projectStore.run('batch', { steps: buildMoveSteps(items, projectStore.project.parts) })
  editorStore.clearLiveTransform()
}

const boxRect = ref<ScreenRect | null>(null)

function onBoxSelectRect(rect: ScreenRect | null) {
  boxRect.value = rect
}

function onSelectParts(ids: string[], mode: SelectMode) {
  // A box on empty space with nothing inside leaves the selection alone unless it replaces it.
  editorStore.updatePartSelection(ids, mode)
}

function onPlacingPoseChange(
  pose: { position: Vec3; yawRad: number; rotation?: Transform['rotation'] } | null,
) {
  editorStore.setPlacingLandingPose(pose)
}

function onPlacingMountChange(hit: ViewportMountHit | null) {
  editorStore.setPlacingMount(hit)
}

/** Parts a dragged expansion board could land on (empty for any other part). */
const mountTargets = computed(() =>
  editorStore.placing
    ? computeMountTargets(editorStore.placing.partId, projectStore.project.parts)
    : [],
)
const mountLinks = computed(() => mountLinksOf(projectStore.project.parts))
/** Red tip beside the cursor over a host the dragged board does not fit. */
const mountTip = computed(() => {
  const hit = editorStore.placingMount
  return hit && hit.state !== 'fits' ? (hit.tip ?? null) : null
})
const mountSnapped = computed(() => editorStore.placingMount?.state === 'fits')

/** Green/amber hint while a part is placed or slid near a breadboard (7.12). */
const snapPreview = ref<SnapPreview | null>(null)

function onSnapPreview(preview: SnapPreview | null) {
  snapPreview.value = preview
}

function onPinHover(pick: ViewportPinPick | null) {
  editorStore.setHoveredWirePin(pick)
}

function onWireStart(pick: ViewportPinPick) {
  if (simStore.isEditingLocked) return
  const from = { partInstanceId: pick.partInstanceId, pinId: pick.pinId }
  if (isPinOccupied(projectStore.project, from)) return
  const color = pickAutoWireColor({
    from,
    parts: projectStore.project.parts,
    existingSignalWireCount: countSignalWires(projectStore.project.wires),
  })
  editorStore.startDraftWire(from, color)
}

function onWireAddBend(point: Vec3) {
  if (simStore.isEditingLocked) return
  editorStore.addDraftWireBend(point)
}

function onWireFinish(pick: ViewportPinPick) {
  if (simStore.isEditingLocked) return
  const draft = editorStore.draftWire
  if (!draft) return
  const to = { partInstanceId: pick.partInstanceId, pinId: pick.pinId }
  if (isPinOccupied(projectStore.project, draft.from) || isPinOccupied(projectStore.project, to)) {
    return
  }
  const color = pickAutoWireColor({
    from: draft.from,
    to,
    parts: projectStore.project.parts,
    existingSignalWireCount: countSignalWires(projectStore.project.wires),
  })
  const bends2d: [number, number][] = draft.bends3d.map((p) => [
    Math.round(p[0] * 1000 * 10) / 10,
    Math.round(p[2] * 1000 * 10) / 10,
  ])
  const wireId = crypto.randomUUID()
  projectStore.run('add_wire', {
    id: wireId,
    from: draft.from,
    to,
    color,
    style: 'curved',
    bends: bends2d,
    bends3d: draft.bends3d,
  })
  editorStore.cancelDraftWire()
  editorStore.selectWire(wireId)
}

/** Bend handles moved, added or removed in 3D: one undo step (Wire Hop-overs v1). */
function onWireBendsCommit(wireId: string, bends3d: Vec3[]) {
  if (simStore.isEditingLocked) return
  projectStore.run('update_wire', {
    id: wireId,
    bends3d,
    // The 2D view draws `bends` (millimetres) when it has any, so keep both in step.
    bends: bends3d.map(([x, , z]) => [Math.round(x * 10000) / 10, Math.round(z * 10000) / 10]),
  })
}

function onButtonPress(partInstanceId: string, pressed: boolean) {
  void simStore.setButtonPressed(partInstanceId, pressed)
}

function onPotChange(partInstanceId: string, ratio: number) {
  void simStore.setPotRatio(partInstanceId, ratio)
}

function onSwitchToggle(partInstanceId: string) {
  void simStore.toggleSwitchPosition(partInstanceId)
}

function onDipToggle(partInstanceId: string, index: number) {
  void simStore.toggleDipSwitch(partInstanceId, index)
}

function onKeypadPress(partInstanceId: string, key: string, pressed: boolean) {
  void simStore.setKeypadKeyPressed(partInstanceId, key, pressed)
}

function onTouchInteract(partInstanceId: string, pressed: boolean) {
  const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
  const catalog = part ? getCatalogPart(part.partId) : undefined
  const mode = part?.properties.mode ?? catalog?.properties.mode ?? 'momentary'
  if (mode === 'toggle') {
    if (pressed) void simStore.toggleTouchActive(partInstanceId)
  } else {
    void simStore.setTouchActive(partInstanceId, pressed)
  }
}

function onRfidCardDrag(cardId: string, position: Vec3) {
  // Dragging takes the card off a reader it was held on.
  if (simStore.getRfidHold(cardId)) void simStore.setRfidCard(cardId, { kind: 'release' })
  void simStore.setRfidCard(cardId, { kind: 'move', position })
}

function onIrKeyPress(partInstanceId: string, key: string, pressed: boolean) {
  if (!pressed) {
    void simStore.triggerIrRemoteKey(partInstanceId, null)
    return
  }
  const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
  const catalog = part ? getCatalogPart(part.partId) : undefined
  const address =
    typeof part?.properties.address === 'number'
      ? part.properties.address
      : typeof catalog?.properties.address === 'number'
        ? catalog.properties.address
        : 0
  const keys = catalog?.properties.keys as Record<string, number> | undefined
  void simStore.triggerIrRemoteKey(partInstanceId, key, address, keys?.[key])
}

function onBenchSupplyKnob(
  partInstanceId: string,
  control: 'voltage' | 'current',
  steps: number,
  fine: boolean,
) {
  const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
  if (!part) return
  const patch = turnBenchSupplyKnob(simStore.getBenchSupplySettings(part), control, steps, fine)
  void simStore.setBenchSupplySetting(partInstanceId, patch)
}

function onBenchSupplyOutputToggle(partInstanceId: string) {
  const part = projectStore.project.parts.find((p) => p.id === partInstanceId)
  if (!part) return
  const outputOn = !simStore.getBenchSupplySettings(part).outputOn
  void simStore.setBenchSupplySetting(partInstanceId, { outputOn })
}

function onProjectedBadges(badges: ViewportProjectedBadge[]) {
  projectedBadges.value = badges
}

function onModelError(payload: {
  partInstanceId: string
  partId: string
  partName: string
  message: string
}) {
  editorStore.reportModelError(payload.partInstanceId, payload.message)
}

// Double-click on a part card drops it in the middle of the current view.
watch(
  () => editorStore.quickPlaceRequest,
  (req) => {
    if (!req || simStore.isEditingLocked) return
    const dropPos = viewportRef.value?.resolveCenterDropPosition() ?? [0, 0, 0]
    const payload = createAddPartPayload({
      partId: req.partId,
      existingParts: projectStore.project.parts,
      position: dropPos,
      yawRad: 0,
    })
    projectStore.run('add_part', payload)
    editorStore.selectPart(payload.id)
  },
)
</script>

<template>
  <div
    ref="containerRef"
    data-tour="viewport"
    class="relative flex min-h-0 flex-1 overflow-hidden bg-cirku-viewport"
    @dragover="onViewportDragOver"
    @dragleave="onViewportDragLeave"
    @drop="void onViewportDrop($event)"
  >
    <!-- 3D Pane (shown in '3d' and 'split' modes) -->
    <div
      v-if="editorStore.viewMode === '3d' || editorStore.viewMode === 'split'"
      data-testid="viewport-3d"
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      <CirkuViewport
        ref="viewportRef"
        :graphics="graphicsStore.profile"
        :camera="projectStore.project.scene.camera"
        :camera-request="editorStore.cameraRequest"
        :parts="viewportParts"
        :wires="viewportWires"
        :models="viewportModels"
        :zones="viewportZones"
        :network="networkOverlay"
        :people="viewportPeople"
        :day-night="viewportDayNight"
        :drawing-path-person-id="editorStore.drawingPathPersonId"
        :water="viewportWater"
        :fire="viewportFire"
        :selected-part-id="editorStore.selectedPartId"
        :selected-part-ids="editorStore.selectedPartIds"
        :selected-wire-id="editorStore.selectedWireId"
        :selected-wire-bend-index="editorStore.selectedWireBendIndex"
        :selected-model-id="editorStore.selectedModelId"
        :highlighted-pin="editorStore.hoveredPin"
        :highlighted-wire-ids="highlightedWireIds"
        :highlighted-net-pins="highlightedNetPins"
        :occupied-pin-keys="occupiedPinKeys"
        :draft-wire="editorStore.draftWire"
        :floating-badges="simStore.floatingBadges"
        :active-tool="editorStore.activeTool"
        :grid-snap-m="projectStore.project.scene.gridSnapM"
        :placing="viewportPlacing"
        :mount-targets="mountTargets"
        :mount-links="mountLinks"
        :cameras="viewportCameras"
        :sensor-beam="sensorBeam"
        :locked="simStore.isEditingLocked"
        @camera-change="onCameraChange"
        @camera-move-start="editorStore.dismissCameraHint()"
        @select-part="editorStore.selectPart"
        @select-parts="onSelectParts"
        @box-select-rect="onBoxSelectRect"
        @parts-transform-commit="onPartsTransformCommit"
        @select-wire="editorStore.selectWire"
        @select-wire-bend="editorStore.selectWireBend"
        @wire-bends-commit="onWireBendsCommit"
        @select-model="editorStore.selectModel"
        @model-transform-commit="onModelTransformCommit"
        @pin-hover="onPinHover"
        @snap-preview="onSnapPreview"
        @wire-start="onWireStart"
        @wire-add-bend="onWireAddBend"
        @wire-finish="onWireFinish"
        @button-press="onButtonPress"
        @pot-change="onPotChange"
        @switch-toggle="onSwitchToggle"
        @dip-toggle="onDipToggle"
        @keypad-press="onKeypadPress"
        @touch-interact="onTouchInteract"
        @rfid-card-drag="onRfidCardDrag"
        @ir-key-press="onIrKeyPress"
        @control-press="onControlPress"
        @knob-click="onKnobClick"
        @control-hover="controlHover = $event"
        @bench-supply-knob="onBenchSupplyKnob"
        @bench-supply-output-toggle="onBenchSupplyOutputToggle"
        @projected-badges="onProjectedBadges"
        @part-transform-preview="onPartTransformPreview"
        @part-transform-commit="onPartTransformCommit"
        @part-transform-end="onPartTransformEnd"
        @move-refused="onMoveRefused"
        @placing-pose-change="onPlacingPoseChange"
        @placing-mount-change="onPlacingMountChange"
        @model-error="onModelError"
        @zone-resize-commit="onZoneResizeCommit"
        @person-select="onPersonSelect"
        @water-item-select="onWaterItemSelect"
        @water-hose-select="onWaterHoseSelect"
        @water-item-move="onWaterItemMove"
        @water-hose-pick="onWaterHosePick"
        @fire-item-select="onFireItemSelect"
        @fire-item-move="onFireItemMove"
        @person-waypoint-add="onPersonWaypointAdd"
        @person-waypoint-move="onPersonWaypointMove"
        @person-waypoint-delete="onPersonWaypointDelete"
        @fps="onFps"
        @camera-frame="onCameraPreviewFrame"
      />

      <!-- Camera pop-out (Phase 9 UI v1, section C) -->
      <CameraPopout v-if="cameraStore.popout" />

      <!-- Selection box while dragging on empty space (Select tool) -->
      <div
        v-if="boxRect"
        data-testid="selection-box"
        class="pointer-events-none absolute z-20 border border-brand bg-brand/10"
        :style="{
          left: `${boxRect.x}px`,
          top: `${boxRect.y}px`,
          width: `${boxRect.width}px`,
          height: `${boxRect.height}px`,
        }"
      />

      <!-- Live floating pin change badges (2.5, 04-running-serial.png) -->
      <div
        v-for="badge in projectedBadges"
        :key="badge.id"
        :style="{ left: `${badge.screenX}px`, top: `${badge.screenY}px` }"
        :title="badge.title"
        :class="[
          'absolute z-20 -translate-x-1/2 -translate-y-full rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap shadow-sm select-none',
          badge.title ? 'pointer-events-auto' : 'pointer-events-none',
          badge.tone === 'high'
            ? 'bg-status-run text-white'
            : badge.tone === 'info'
              ? 'bg-status-info text-white'
              : badge.tone === 'error'
                ? 'bg-red-600 text-white'
                : 'bg-cirku-inverse/90 text-white',
        ]"
      >
        {{ badge.text }}
      </div>

      <!-- Snap preview: green = will snap, amber = would short or pins off (7.12) -->
      <div
        v-if="snapPreview"
        :class="[
          'pointer-events-none absolute bottom-12 left-1/2 z-20 -translate-x-1/2 rounded-md px-2.5 py-1 text-xs font-medium text-white shadow-sm select-none',
          snapPreview.tone === 'ok' ? 'bg-status-run' : 'bg-amber-600',
        ]"
        data-testid="snap-preview"
      >
        {{ snapPreview.text }}
      </div>

      <!-- Moving-object path drawing hint badge -->
      <div
        v-if="editorStore.drawingPathPersonId"
        class="pointer-events-none absolute top-3 left-3 z-20 rounded-lg bg-cirku-inverse/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-sm select-none"
      >
        Click on the floor to add path points · Enter to finish · Right-click a dot to delete
      </div>

      <!-- Hose drawing hint badge -->
      <div
        v-if="hoseHint"
        class="pointer-events-none absolute top-3 left-3 z-20 rounded-lg bg-cirku-inverse/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-sm select-none"
      >
        {{ hoseHint }}
      </div>

      <!-- Screw or potentiometer clicked in 3D: its slider, and the label while hovering -->
      <KnobSlider
        v-if="openKnob && openKnobPart"
        :key="`${openKnob.partId}|${openKnob.knobId}`"
        :part="openKnobPart"
        :knob-id="openKnob.knobId"
        :style="{ left: `${openKnob.left}px`, top: `${openKnob.top}px` }"
        @preview="onKnobPreview"
        @close="openKnob = null"
      />
      <div
        v-else-if="controlHover"
        :style="{ left: `${controlHover.screenX + 14}px`, top: `${controlHover.screenY - 34}px` }"
        class="pointer-events-none absolute z-20 rounded-lg bg-cirku-inverse/95 px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-white shadow-md select-none"
        data-testid="control-tooltip"
      >
        {{ controlHover.label }}
      </div>

      <!-- Dark pin/hole hover tooltip (Wire tool; red when pin/hole is occupied) -->
      <div
        v-if="hoveredPinTooltip"
        :style="hoveredPinTooltip.style"
        :class="[
          'pointer-events-none absolute z-20 flex flex-col rounded-lg px-2.5 py-1.5 text-[11px] whitespace-nowrap text-white shadow-md select-none',
          hoveredPinTooltip.occupied
            ? 'border border-red-400/80 bg-red-700/95'
            : 'bg-cirku-inverse/95',
        ]"
      >
        <span class="font-semibold text-white">{{ hoveredPinTooltip.title }}</span>
        <span v-if="hoveredPinTooltip.level" class="font-mono text-[10px] text-white">
          {{ hoveredPinTooltip.level }}
        </span>
        <span
          v-if="hoveredPinTooltip.detail"
          :class="['text-[10px]', hoveredPinTooltip.occupied ? 'text-red-100' : 'text-white/75']"
        >
          {{ hoveredPinTooltip.detail }}
        </span>
      </div>

      <!-- Top-right camera presets + fullscreen (3D view) -->
      <div class="pointer-events-none absolute top-3 right-3 z-10">
        <ViewportCameraBar />
      </div>
    </div>

    <!-- Right of Split: breadboard or dashboard (toggle in the pane header, 5.6) -->
    <div
      v-if="editorStore.viewMode === 'split'"
      data-testid="split-right-pane"
      class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-cirku-border"
    >
      <div
        class="flex h-8 shrink-0 items-center justify-end border-b border-cirku-border bg-cirku-panel px-2"
      >
        <div
          role="group"
          aria-label="Split right side"
          class="inline-flex h-6 items-center rounded-md bg-cirku-subtle p-0.5"
        >
          <button
            v-for="opt in splitRightOptions"
            :key="opt.value"
            type="button"
            :aria-pressed="editorStore.splitRight === opt.value"
            :class="[
              'h-5 rounded px-2 text-[11px] font-medium transition-colors',
              editorStore.splitRight === opt.value
                ? 'bg-cirku-panel text-cirku-text shadow-2xs'
                : 'text-cirku-muted hover:text-cirku-text',
            ]"
            @click="editorStore.setSplitRight(opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
      <div class="relative min-h-0 flex-1 overflow-hidden">
        <DashboardView v-if="editorStore.splitRight === 'dashboard'" compact />
        <Breadboard2DView v-else />
      </div>
    </div>

    <!-- 2D Breadboard SVG Pane (ADR-013) -->
    <div
      v-if="editorStore.viewMode === 'breadboard'"
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      <Breadboard2DView />
    </div>

    <!-- Dashboard (Network and Dashboard v1 D, 5.6) -->
    <div
      v-if="editorStore.viewMode === 'dashboard'"
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      <DashboardView />
    </div>

    <!-- Drag-and-drop 3D model overlay (World and Custom Parts v1 C) -->
    <div
      v-if="isFileDragOver"
      class="pointer-events-none absolute inset-3 z-30 flex items-center justify-center rounded-xl border-2 border-dashed border-brand bg-brand/10 backdrop-blur-[1px]"
    >
      <div class="rounded-lg bg-cirku-panel px-4 py-2.5 text-xs font-semibold text-brand shadow-md">
        Drop 3D model to import (.glb, .gltf, .obj, .stl)
      </div>
    </div>

    <!-- Wire-drawing hint badge -->
    <div
      v-if="editorStore.draftWire"
      class="pointer-events-none absolute top-3 left-3 z-20 rounded-lg bg-cirku-inverse/90 px-2.5 py-1 text-[11px] font-medium text-white shadow-sm select-none"
    >
      Click a pin or hole to finish · Click space to bend · Backspace undo bend · Esc cancel
    </div>

    <!-- Placing cursor tooltip -->
    <div
      v-if="placingTooltipStyle && placingCatalogPart"
      :style="placingTooltipStyle"
      class="pointer-events-none absolute z-20 flex items-center gap-1.5 rounded-lg bg-cirku-inverse/95 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap text-white shadow-md select-none"
    >
      <span class="font-semibold text-white">{{ placingCatalogPart.displayName }}</span>
      <span v-if="mountTip" class="font-semibold text-red-300" data-testid="mount-tip"
        >· {{ mountTip }} · Release to place beside it</span
      >
      <span v-else-if="mountSnapped" class="font-semibold text-orange-300" data-testid="mount-snap"
        >· Release to mount</span
      >
      <span v-else class="text-white/75">· Release to place · R rotate · Esc cancel</span>
    </div>

    <!-- Bottom-left counts chip -->
    <div
      v-if="editorStore.viewMode !== 'dashboard'"
      class="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg border border-cirku-border bg-cirku-panel/95 px-2.5 py-1 text-xs font-medium text-cirku-muted shadow-sm backdrop-blur-xs select-none"
    >
      {{ countsLabel }}
    </div>

    <!-- Bottom-centre hint + floating toolbar -->
    <div
      v-if="editorStore.viewMode !== 'dashboard'"
      class="pointer-events-none absolute right-0 bottom-3 left-0 z-10 flex flex-col items-center gap-2"
    >
      <ViewportHintBar v-if="editorStore.viewMode !== 'breadboard'" />
      <ViewportToolbar :locked="simStore.isEditingLocked" />
    </div>
  </div>
</template>
