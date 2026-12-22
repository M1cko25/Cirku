<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AmbientLight,
  BoxGeometry,
  Box3,
  Box3Helper,
  Color,
  DirectionalLight,
  EdgesGeometry,
  GridHelper,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Scene,
  SphereGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Vec3 } from './camera'
import { parseGlbBytes } from './modelCache'

export interface PartBuilderPinMarker {
  id: string
  position: Vec3
}

const props = withDefaults(
  defineProps<{
    /** GLB to preview (built from spec.json or the user's own model). */
    glbBytes: Uint8Array | null
    pins?: readonly PartBuilderPinMarker[]
    selectedPinId?: string | null
    /** `place`: clicking the model emits `modelPick` (pin placement for user GLBs). */
    pickMode?: 'none' | 'place'
    /** Feature id being edited (scrolled or dragged): its part of the model is outlined. */
    highlightId?: string | null
    /** Where the selected control is on the model: outlined in orange. */
    spot?: { position: Vec3; sizeMm: readonly [number, number]; rotationDeg: number } | null
  }>(),
  { pins: () => [], selectedPinId: null, pickMode: 'none', highlightId: null, spot: null },
)

const emit = defineEmits<{
  modelPick: [point: Vec3]
  pinClick: [pinId: string]
}>()

const hostRef = ref<HTMLElement | null>(null)

let renderer: WebGLRenderer | null = null
let scene: Scene | null = null
let camera: PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let resizeObserver: ResizeObserver | null = null
let rafId: number | null = null
let modelRoot: Group | null = null
let loadToken = 0
let framedOnce = false
let pointerDownPos: { x: number; y: number } | null = null

const pinsRoot = new Group()
const pinGeometry = new SphereGeometry(1, 12, 8)
const pinMaterial = new MeshBasicMaterial({ color: '#f97316', depthTest: false })
const pinSelectedMaterial = new MeshBasicMaterial({ color: '#2563eb', depthTest: false })
const raycaster = new Raycaster()
const ndc = new Vector2()

function disposeObject(root: Object3D) {
  root.traverse((obj) => {
    if (obj instanceof Mesh) {
      obj.geometry.dispose()
      const mats: Material[] = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) m.dispose()
    }
  })
}

let highlightBox: Box3Helper | null = null

/** Outline the feature's meshes (nodes are named `<kind>_<id>` or `<kind>_<id>_pin<n>`). */
function syncHighlight() {
  if (highlightBox) {
    scene?.remove(highlightBox)
    highlightBox.dispose()
    highlightBox = null
  }
  const id = props.highlightId
  if (!id || !modelRoot || !scene) return
  const box = new Box3()
  modelRoot.traverse((obj) => {
    const m = /^[a-z0-9]+_(.+?)(?:_pin\d+)?$/.exec(obj.name)
    if (m && m[1] === id) box.union(new Box3().setFromObject(obj))
  })
  if (box.isEmpty()) return
  highlightBox = new Box3Helper(box, new Color('#2563eb'))
  highlightBox.renderOrder = 11
  scene.add(highlightBox)
}

let spotOutline: LineSegments | null = null

/** Outline the selected control's clickable area, just above the surface it sits on. */
function syncSpot() {
  if (spotOutline) {
    scene?.remove(spotOutline)
    spotOutline.geometry.dispose()
    ;(spotOutline.material as Material).dispose()
    spotOutline = null
  }
  const spot = props.spot
  if (!spot || !scene) return
  const plate = new BoxGeometry(spot.sizeMm[0] / 1000, 0.0006, spot.sizeMm[1] / 1000)
  spotOutline = new LineSegments(
    new EdgesGeometry(plate),
    new LineBasicMaterial({ color: '#f97316', depthTest: false }),
  )
  plate.dispose()
  spotOutline.position.set(spot.position[0], spot.position[1], spot.position[2])
  spotOutline.rotation.y = (spot.rotationDeg * Math.PI) / 180
  spotOutline.renderOrder = 12
  scene.add(spotOutline)
}

function markerRadius(): number {
  if (!modelRoot) return 0.0008
  const size = new Box3().setFromObject(modelRoot).getSize(new Vector3())
  return Math.min(0.0015, Math.max(0.0005, Math.max(size.x, size.z) / 120))
}

function syncPins() {
  while (pinsRoot.children.length > 0) pinsRoot.remove(pinsRoot.children[0]!)
  const r = markerRadius()
  for (const pin of props.pins) {
    const m = new Mesh(
      pinGeometry,
      pin.id === props.selectedPinId ? pinSelectedMaterial : pinMaterial,
    )
    m.position.set(pin.position[0], pin.position[1], pin.position[2])
    m.scale.setScalar(pin.id === props.selectedPinId ? r * 1.6 : r)
    m.renderOrder = 10
    m.userData.pinId = pin.id
    pinsRoot.add(m)
  }
}

function frame(root: Object3D) {
  if (!camera || !controls) return
  const box = new Box3().setFromObject(root)
  if (box.isEmpty()) return
  const size = box.getSize(new Vector3())
  const center = box.getCenter(new Vector3())
  const radius = Math.max(0.01, size.length() * 0.5)
  const dist = radius * 2.4
  camera.near = Math.max(0.0005, radius / 200)
  camera.far = Math.max(10, radius * 200)
  camera.updateProjectionMatrix()
  camera.position.set(center.x + dist * 0.6, center.y + dist * 0.75, center.z + dist * 0.7)
  controls.target.copy(center)
  controls.update()
}

function loadModel() {
  const token = ++loadToken
  const bytes = props.glbBytes
  if (!bytes) {
    if (modelRoot && scene) {
      scene.remove(modelRoot)
      disposeObject(modelRoot)
      modelRoot = null
    }
    return
  }
  void parseGlbBytes(bytes)
    .then((root) => {
      if (token !== loadToken || !scene) {
        disposeObject(root)
        return
      }
      if (modelRoot) {
        scene.remove(modelRoot)
        disposeObject(modelRoot)
      }
      modelRoot = root
      scene.add(root)
      if (!framedOnce) {
        frame(root)
        framedOnce = true
      }
      syncPins()
      syncHighlight()
    })
    .catch(() => {
      // A transient bad build keeps the last good preview.
    })
}

function setNdc(ev: PointerEvent): boolean {
  if (!renderer) return false
  const rect = renderer.domElement.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return false
  ndc.set(
    ((ev.clientX - rect.left) / rect.width) * 2 - 1,
    -((ev.clientY - rect.top) / rect.height) * 2 + 1,
  )
  return true
}

function onPointerDown(ev: PointerEvent) {
  if (ev.button === 0) pointerDownPos = { x: ev.clientX, y: ev.clientY }
}

function onPointerUp(ev: PointerEvent) {
  const start = pointerDownPos
  pointerDownPos = null
  if (!start || ev.button !== 0 || !camera) return
  if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 5) return
  if (!setNdc(ev)) return
  raycaster.setFromCamera(ndc, camera)

  const pinHit = raycaster.intersectObject(pinsRoot, true)[0]
  if (pinHit && props.pickMode !== 'place') {
    emit('pinClick', pinHit.object.userData.pinId as string)
    return
  }
  if (props.pickMode === 'place' && modelRoot) {
    const hit = raycaster.intersectObject(modelRoot, true)[0]
    if (hit) {
      const p = hit.point
      emit('modelPick', [
        Math.round(p.x * 1e5) / 1e5,
        Math.round(p.y * 1e5) / 1e5,
        Math.round(p.z * 1e5) / 1e5,
      ])
    }
  }
}

function syncSize() {
  const host = hostRef.value
  if (!host || !renderer || !camera) return
  const w = Math.max(1, host.clientWidth)
  const h = Math.max(1, host.clientHeight)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  renderer.setSize(w, h, false)
}

/** Render one frame and return it as PNG bytes (card thumbnail). */
async function capture(size = 256): Promise<Uint8Array | null> {
  if (!renderer || !scene || !camera || !modelRoot) return null
  const prevBg = scene.background
  const grid = scene.getObjectByName('builder-grid')
  scene.background = new Color('#f1f3f6')
  if (grid) grid.visible = false
  pinsRoot.visible = false
  if (spotOutline) spotOutline.visible = false
  const savedPos = camera.position.clone()
  const savedTarget = controls?.target.clone()
  frame(modelRoot)
  renderer.render(scene, camera)
  const src = renderer.domElement
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  const side = Math.min(src.width, src.height)
  ctx?.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, size, size)
  scene.background = prevBg
  if (grid) grid.visible = true
  pinsRoot.visible = true
  if (spotOutline) spotOutline.visible = true
  camera.position.copy(savedPos)
  if (savedTarget && controls) {
    controls.target.copy(savedTarget)
    controls.update()
  }
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null
}

function resetView() {
  if (modelRoot) frame(modelRoot)
}

defineExpose({ capture, resetView })

onMounted(() => {
  const host = hostRef.value
  if (!host) return
  scene = new Scene()
  scene.background = new Color('#eef0f4')
  camera = new PerspectiveCamera(40, 1, 0.001, 50)
  camera.position.set(0.08, 0.08, 0.08)
  renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  host.appendChild(renderer.domElement)

  scene.add(new AmbientLight('#ffffff', 0.8))
  scene.add(new HemisphereLight('#ffffff', '#d9dde6', 0.5))
  const dir = new DirectionalLight('#ffffff', 1.4)
  dir.position.set(0.3, 0.6, 0.4)
  scene.add(dir)
  const grid = new GridHelper(0.3, 30, '#cbd5e1', '#e2e8f0')
  grid.name = 'builder-grid'
  scene.add(grid)
  scene.add(pinsRoot)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08

  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => syncSize())
    resizeObserver.observe(host)
  }
  syncSize()
  loadModel()
  syncSpot()

  const loop = () => {
    rafId = requestAnimationFrame(loop)
    controls?.update()
    if (renderer && scene && camera) renderer.render(scene, camera)
  }
  loop()
})

watch(
  () => props.glbBytes,
  () => loadModel(),
)
watch(
  () => [props.pins, props.selectedPinId] as const,
  () => syncPins(),
  { deep: true },
)

watch(
  () => props.highlightId,
  () => syncHighlight(),
)

watch(
  () => props.spot,
  () => syncSpot(),
  { deep: true },
)

onBeforeUnmount(() => {
  spotOutline?.geometry.dispose()
  if (rafId !== null) cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  if (renderer) {
    renderer.domElement.removeEventListener('pointerdown', onPointerDown)
    renderer.domElement.removeEventListener('pointerup', onPointerUp)
    renderer.dispose()
    renderer.domElement.remove()
  }
  controls?.dispose()
  if (modelRoot) disposeObject(modelRoot)
  pinGeometry.dispose()
  pinMaterial.dispose()
  pinSelectedMaterial.dispose()
})
</script>

<template>
  <div
    ref="hostRef"
    :class="['relative h-full w-full overflow-hidden', pickMode === 'place' && 'cursor-crosshair']"
  />
</template>
