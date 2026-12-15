<script setup lang="ts">
import { onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { useLoop, useTres } from '@tresjs/core'
import {
  type DirectionalLight,
  Group,
  type LineSegments,
  type Material,
  Matrix3,
  MOUSE,
  type Object3D,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  Raycaster,
  ShadowMaterial,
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
  type ViewportCameraRequest,
  type ViewportPartItem,
  type ViewportPinHighlight,
  type ViewportPlacingSpec,
  type ViewportToolMode,
} from './camera'
import { SCENE_DEFAULTS } from './defaults'
import { createMetricGridMaterial } from './gridMaterial'
import {
  instantiateGhostModel,
  instantiatePartModel,
  loadPartModel,
  type ModelBounds,
} from './modelCache'
import {
  isBreadboardPartId,
  snapPartToBreadboards,
  yawRadFromQuat,
  type LocalPinOffset,
  type PlacedBreadboardRef,
} from './breadboardSnap'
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
import {
  applyLedLensTint,
  boundsFromStandInSize,
  createErrorStandIn,
  createLandingFootprint,
  createLoadingStandIn,
  createOutlineBox,
  createPinHighlightMarker,
  disposeOwnedVisual,
} from './partVisuals'

const props = withDefaults(
  defineProps<{
    camera: SceneCameraPose
    cameraRequest: ViewportCameraRequest | null
    parts: readonly ViewportPartItem[]
    selectedPartId: string | null
    highlightedPin?: ViewportPinHighlight | null
    activeTool?: ViewportToolMode
    gridSnapM?: number
    placing?: ViewportPlacingSpec | null
  }>(),
  {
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

const { camera: activeCamera, renderer, scene } = useTres()
const { onBeforeRender } = useLoop()

const keyLight = shallowRef<DirectionalLight | null>(null)
const gridGeometry = new PlaneGeometry(SCENE_DEFAULTS.gridPlaneSizeM, SCENE_DEFAULTS.gridPlaneSizeM)
const gridMaterial = createMetricGridMaterial()
const shadowPlaneGeometry = new PlaneGeometry(4, 4)
const shadowPlaneMaterial = new ShadowMaterial({ opacity: 0.12 })

const partsRoot = new Group()
partsRoot.name = 'cirku-parts-root'

const ghostRoot = new Group()
ghostRoot.name = 'cirku-placing-ghost'
ghostRoot.visible = false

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
  group: Group
  content: Group | null
  contentOwned: boolean
  localPins: LocalPinOffset[]
  overrideMaterials: Material[]
  bounds: ModelBounds
  outline: LineSegments | null
  outlineKind: 'selected' | 'hovered' | null
  loadToken: number
}

const partEntries = new Map<string, PlacedPartEntry>()

let controls: OrbitControls | null = null
let transformControls: TransformControls | null = null
let resizeObserver: ResizeObserver | null = null
let activePreset: SceneCameraPreset = props.camera.preset
let isApplyingExternalPose = false
let shiftHeld = false
let hoveredPartId: string | null = null

let isGizmoDragging = false
let gizmoStartTransform: PartTransform | null = null
let gizmoTargetId: string | null = null

interface SurfaceSlideState {
  partId: string
  startClientX: number
  startClientY: number
  moved: boolean
  startTransform: PartTransform
  offsetX: number
  offsetZ: number
}
let surfaceSlide: SurfaceSlideState | null = null

interface PointerClickState {
  clientX: number
  clientY: number
  hitPartId: string | null
}
let pointerClick: PointerClickState | null = null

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
    if (!isBreadboardPartId(entry.partId)) continue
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
  } else if (surfaceSlide?.moved || isGizmoDragging) {
    el.style.cursor = 'grabbing'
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

function refreshEntryOutline(entry: PlacedPartEntry | undefined) {
  if (!entry) return
  const desired: 'selected' | 'hovered' | null =
    entry.id === props.selectedPartId
      ? 'selected'
      : entry.id === hoveredPartId && !props.placing
        ? 'hovered'
        : null

  if (entry.outlineKind === desired && entry.outline) return
  clearEntryOutline(entry)
  if (!desired) return

  const color = desired === 'selected' ? '#e0501f' : '#71717a'
  const opacity = desired === 'selected' ? 0.95 : 0.65
  const pad = desired === 'selected' ? 0.0018 : 0.0012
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
}

function syncPinHighlight() {
  const target = props.highlightedPin
  if (!target) {
    pinHighlightMarker.visible = false
    return
  }
  const entry = partEntries.get(target.partInstanceId)
  if (!entry || !entry.content || !entry.group.visible) {
    pinHighlightMarker.visible = false
    return
  }
  const pinNode = entry.content.getObjectByName(`pin_${target.pinId}`)
  if (!pinNode) {
    pinHighlightMarker.visible = false
    return
  }
  entry.group.updateMatrixWorld(true)
  pinNode.getWorldPosition(tempVec)
  pinHighlightMarker.position.copy(tempVec)
  pinHighlightMarker.visible = true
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
  entry.group.add(content)
  rebuildEntryOutline(entry)
  syncPinHighlight()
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
  const seen = new Set<string>()

  for (const part of parts) {
    seen.add(part.id)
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
        group,
        content: null,
        contentOwned: false,
        localPins: [],
        overrideMaterials: [],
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
      loadEntryModel(entry)
    } else {
      entry.name = part.name
      entry.group.visible = part.visible
      const isActiveDragTarget =
        (isGizmoDragging && gizmoTargetId === part.id) ||
        (surfaceSlide !== null && surfaceSlide.partId === part.id)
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
        loadEntryModel(entry)
      } else if (entry.ledColor !== part.ledColor) {
        entry.ledColor = part.ledColor
        if (entry.content && !entry.contentOwned && entry.ledColor) {
          applyLedLensTint(entry.content, entry.ledColor, entry.overrideMaterials)
        }
      }
    }
  }

  for (const [id, entry] of partEntries) {
    if (seen.has(id)) continue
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

  syncTransformControls()
  syncPinHighlight()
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

function syncGhostModel(spec: ViewportPlacingSpec | null) {
  if (!spec) {
    lastGhostKey = ''
    ghostLoadToken++
    ghostRoot.visible = false
    clearGhostVisuals()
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

  if (targets.length > 0) {
    const hits = raycaster.intersectObjects(targets, true)
    const candidates: SurfaceHitCandidate[] = []
    for (const hit of hits) {
      if (!hit.object.userData.isPartMesh) continue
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

function updateGhostPose() {
  const spec = props.placing
  if (!spec || !spec.pointer) {
    ghostRoot.visible = false
    emit('placingPoseChange', null)
    return
  }

  const rect = renderer.domElement.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) {
    ghostRoot.visible = false
    emit('placingPoseChange', null)
    return
  }

  const ndcX = (spec.pointer.x / rect.width) * 2 - 1
  const ndcY = -(spec.pointer.y / rect.height) * 2 + 1
  const hit = raycastSurface(ndcX, ndcY)
  if (!hit) {
    ghostRoot.visible = false
    emit('placingPoseChange', null)
    return
  }

  let snapped = snapPlacementPosition(hit, props.gridSnapM, spec.freeSnap)
  if (!spec.freeSnap) {
    const bbSnap = snapPartToBreadboards({
      partId: spec.partId,
      worldPosition: hit,
      yawRad: spec.rotationY,
      breadboards: getPlacedBreadboards(),
      localPins: ghostLocalPins.length > 0 ? ghostLocalPins : undefined,
    })
    if (bbSnap) {
      snapped = bbSnap.snappedPosition
    }
  }
  ghostRoot.position.set(snapped[0], snapped[1], snapped[2])
  ghostRoot.rotation.set(0, spec.rotationY, 0)
  ghostRoot.visible = true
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
  if (props.placing || props.activeTool === 'select' || !props.selectedPartId) {
    transformControls.detach()
    return
  }
  const entry = partEntries.get(props.selectedPartId)
  if (!entry || !entry.group.visible) {
    transformControls.detach()
    return
  }
  transformControls.setMode(props.activeTool === 'rotate' ? 'rotate' : 'translate')
  updateTransformSnap()
  if (transformControls.object !== entry.group) {
    transformControls.attach(entry.group)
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

function setupControls() {
  const cam = activeCamera.value
  if (!cam || controls) return

  const nextControls = new OrbitControls(cam, renderer.domElement)
  nextControls.enableDamping = true
  nextControls.dampingFactor = 0.08
  nextControls.screenSpacePanning = true
  nextControls.minDistance = 0.05
  nextControls.maxDistance = 4.0
  nextControls.maxPolarAngle = Math.PI * 0.495
  nextControls.mouseButtons = {
    LEFT: MOUSE.ROTATE,
    MIDDLE: MOUSE.DOLLY,
    RIGHT: MOUSE.PAN,
  }

  nextControls.addEventListener('start', () => {
    if (isApplyingExternalPose) return
    tween = null
    activePreset = 'orbit'
    emit('cameraMoveStart')
  })

  nextControls.addEventListener('end', () => {
    if (isApplyingExternalPose || tween) return
    emitCurrentCamera(activePreset)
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
    const partId =
      typeof attached?.userData.partInstanceId === 'string'
        ? attached.userData.partInstanceId
        : null

    if (dragging && attached && partId) {
      gizmoTargetId = partId
      gizmoStartTransform = readGroupTransform(attached)
    } else if (!dragging && gizmoTargetId) {
      const entry = partEntries.get(gizmoTargetId)
      const start = gizmoStartTransform
      const finishedId = gizmoTargetId
      gizmoTargetId = null
      gizmoStartTransform = null
      if (entry && start) {
        entry.group.position.y = clampAboveFloor(entry.group.position.y)
        const finalTransform = readGroupTransform(entry.group)
        if (!transformsEqual(start, finalTransform)) {
          emit('partTransformCommit', finishedId, finalTransform)
        }
      }
      emit('partTransformEnd')
    }
  })

  tc.addEventListener('objectChange', () => {
    if (!isGizmoDragging || !gizmoTargetId) return
    const attached = tc.object
    if (!attached) return
    attached.position.y = clampAboveFloor(attached.position.y)
    emit('partTransformPreview', gizmoTargetId, readGroupTransform(attached))
  })

  transformControls = tc
  scene.value.add(helper)
  updateTransformSnap()
  syncTransformControls()
}

function onCanvasPointerDown(event: PointerEvent) {
  if (event.button !== 0 || props.placing) return
  if (transformControls?.axis || isGizmoDragging) return

  const ndc = clientToNdc(event.clientX, event.clientY)
  if (!ndc) return
  const hitId = raycastParts(ndc.x, ndc.y)

  if (props.activeTool === 'move' && hitId) {
    const entry = partEntries.get(hitId)
    if (entry) {
      const surfaceHit = raycastSurface(ndc.x, ndc.y, hitId)
      const startTransform = readGroupTransform(entry.group)
      surfaceSlide = {
        partId: hitId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        moved: false,
        startTransform,
        offsetX: surfaceHit ? entry.group.position.x - surfaceHit[0] : 0,
        offsetZ: surfaceHit ? entry.group.position.z - surfaceHit[2] : 0,
      }
      if (controls) controls.enabled = false
      if (transformControls) transformControls.enabled = false
      window.addEventListener('pointermove', onWindowSlideMove)
      window.addEventListener('pointerup', onWindowSlideUp)
      window.addEventListener('pointercancel', onWindowSlideUp)
      return
    }
  }

  pointerClick = {
    clientX: event.clientX,
    clientY: event.clientY,
    hitPartId: hitId,
  }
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
  const freeSnap = event.shiftKey || shiftHeld
  let snapped = snapPlacementPosition(rawPos, props.gridSnapM, freeSnap)
  if (!freeSnap) {
    const bbSnap = snapPartToBreadboards({
      partId: entry.partId,
      worldPosition: rawPos,
      yawRad: yawRadFromQuat(readGroupTransform(entry.group).rotation),
      breadboards: getPlacedBreadboards(entry.id),
      localPins: entry.localPins.length > 0 ? entry.localPins : undefined,
    })
    if (bbSnap) {
      snapped = bbSnap.snappedPosition
    }
  }
  entry.group.position.set(snapped[0], snapped[1], snapped[2])
  emit('partTransformPreview', surfaceSlide.partId, readGroupTransform(entry.group))
}

function onWindowSlideUp() {
  window.removeEventListener('pointermove', onWindowSlideMove)
  window.removeEventListener('pointerup', onWindowSlideUp)
  window.removeEventListener('pointercancel', onWindowSlideUp)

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
  if (!slide.moved) {
    emit('selectPart', slide.partId)
    return
  }
  if (entry) {
    entry.group.position.y = clampAboveFloor(entry.group.position.y)
    const finalTransform = readGroupTransform(entry.group)
    if (!transformsEqual(slide.startTransform, finalTransform)) {
      emit('partTransformCommit', slide.partId, finalTransform)
    }
  }
  emit('partTransformEnd')
}

function onCanvasPointerMove(event: PointerEvent) {
  if (props.placing || isGizmoDragging || surfaceSlide) return
  if (transformControls?.axis) {
    setHoveredPart(null)
    return
  }
  const ndc = clientToNdc(event.clientX, event.clientY)
  if (!ndc) return
  setHoveredPart(raycastParts(ndc.x, ndc.y))
}

function onCanvasPointerUp(event: PointerEvent) {
  if (!pointerClick) return
  const click = pointerClick
  pointerClick = null
  if (event.button !== 0 || isGizmoDragging) return

  const dist = Math.hypot(event.clientX - click.clientX, event.clientY - click.clientY)
  if (dist >= CLICK_DRAG_THRESHOLD_PX) return

  if (click.hitPartId) {
    emit('selectPart', click.hitPartId)
  } else if (props.selectedPartId !== null) {
    emit('selectPart', null)
  }
}

function onCanvasPointerLeave() {
  setHoveredPart(null)
}

function onWindowKeyChange(event: KeyboardEvent) {
  if (event.key !== 'Shift') return
  const next = event.type === 'keydown'
  if (shiftHeld !== next) {
    shiftHeld = next
    updateTransformSnap()
  }
}

function onWindowBlur() {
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
  scene.value.add(ghostRoot)
  scene.value.add(pinHighlightMarker)
  setupControls()
  syncPlacedParts(props.parts)
  syncGhostModel(props.placing)
  updateGhostPose()
  syncPinHighlight()

  if (keyLight.value) {
    keyLight.value.shadow.mapSize.set(1024, 1024)
  }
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
  renderer.domElement.addEventListener('pointerleave', onCanvasPointerLeave)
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
  () => props.selectedPartId,
  (nextId, prevId) => {
    if (prevId) refreshEntryOutline(partEntries.get(prevId))
    if (nextId) refreshEntryOutline(partEntries.get(nextId))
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
  () => syncTransformControls(),
)

watch(
  () => props.gridSnapM,
  () => {
    updateTransformSnap()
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
      startTween(getFocusPose(req.target, currentPos, currentTarget))
    } else if (req.kind === 'home') {
      startTween(getHomePose())
    }
  },
)

// Smooth FPS reporting (every 500 ms) + camera tween & OrbitControls damping update.
let frameCount = 0
let fpsWindowStart = performance.now()

const { off } = onBeforeRender(() => {
  const now = performance.now()
  frameCount++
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
})

onBeforeUnmount(() => {
  off()
  renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown, { capture: true })
  renderer.domElement.removeEventListener('pointermove', onCanvasPointerMove)
  renderer.domElement.removeEventListener('pointerup', onCanvasPointerUp)
  renderer.domElement.removeEventListener('pointerleave', onCanvasPointerLeave)
  window.removeEventListener('pointermove', onWindowSlideMove)
  window.removeEventListener('pointerup', onWindowSlideUp)
  window.removeEventListener('pointercancel', onWindowSlideUp)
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

  clearGhostVisuals()
  scene.value.remove(ghostRoot)

  scene.value.remove(pinHighlightMarker)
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

defineExpose({
  resolveCenterDropPosition,
})
</script>

<template>
  <TresPerspectiveCamera :position="camera.position" :fov="45" :near="0.005" :far="30" />

  <!-- Soft ambient + sky/ground fill + directional key light with shadows -->
  <TresAmbientLight :intensity="0.7" />
  <TresHemisphereLight :args="['#ffffff', '#d9dde6', 0.45]" />
  <TresDirectionalLight
    ref="keyLight"
    :position="[0.8, 1.6, 0.9]"
    :intensity="1.25"
    cast-shadow
    :shadow-camera-near="0.1"
    :shadow-camera-far="5"
    :shadow-camera-left="-0.6"
    :shadow-camera-right="0.6"
    :shadow-camera-top="0.6"
    :shadow-camera-bottom="-0.6"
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
