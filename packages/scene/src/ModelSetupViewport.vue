<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  Material,
  Matrix3,
  Mesh,
  PerspectiveCamera,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Vec3 } from './camera'
import { instantiateSceneModel, loadGlbFromBase64 } from './modelCache'
import {
  applyModelMovingParts,
  applySurfacePreviewTints,
  createMountPointMarker,
  type ViewportModelMountPoint,
  type ViewportModelMovingPart,
  type ViewportModelSurface,
} from './modelSetupVisuals'
import { disposeOwnedVisual } from './partVisuals'
import { createZoneVisualGroup, type ViewportZoneItem } from './worldVisuals'

const props = withDefaults(
  defineProps<{
    modelId: string
    glbBase64: string
    surfaces?: readonly ViewportModelSurface[]
    mountPoints?: readonly ViewportModelMountPoint[]
    movingParts?: readonly ViewportModelMovingPart[]
    zones?: readonly ViewportZoneItem[]
    selectedMeshName?: string | null
    pickMode?: 'none' | 'mesh' | 'mount'
  }>(),
  {
    surfaces: () => [],
    mountPoints: () => [],
    movingParts: () => [],
    zones: () => [],
    selectedMeshName: null,
    pickMode: 'none',
  },
)

const emit = defineEmits<{
  meshPick: [payload: { meshName: string; point: Vec3; normal: Vec3 }]
  meshesLoaded: [meshNames: string[]]
}>()

const hostRef = ref<HTMLElement | null>(null)

let renderer: WebGLRenderer | null = null
let scene: Scene | null = null
let camera: PerspectiveCamera | null = null
let controls: OrbitControls | null = null
let resizeObserver: ResizeObserver | null = null
let rafId: number | null = null

let modelGroup: Group | null = null
const ownedMaterials: Material[] = []
const mountsRoot = new Group()
const zonesRoot = new Group()

const raycaster = new Raycaster()
const pointerNdc = new Vector2()
const normalMatrix = new Matrix3()
let pointerDownPos: { x: number; y: number } | null = null
let loadToken = 0

function syncMounts() {
  while (mountsRoot.children.length > 0) {
    const child = mountsRoot.children[0]!
    mountsRoot.remove(child)
    if (child instanceof Group) disposeOwnedVisual(child)
  }
  for (const mp of props.mountPoints) {
    mountsRoot.add(createMountPointMarker(mp))
  }
}

function syncZones() {
  while (zonesRoot.children.length > 0) {
    const child = zonesRoot.children[0]!
    zonesRoot.remove(child)
    if (child instanceof Group) disposeOwnedVisual(child)
  }
  for (const z of props.zones) {
    zonesRoot.add(createZoneVisualGroup({ ...z, selected: true }))
  }
}

function syncModelVisualState() {
  if (!modelGroup) return
  applySurfacePreviewTints(
    modelGroup,
    props.surfaces,
    props.selectedMeshName ?? null,
    ownedMaterials,
  )
  applyModelMovingParts(modelGroup, props.movingParts)
}

function frameModel(root: Group) {
  if (!camera || !controls) return
  const box = new Box3().setFromObject(root)
  if (box.isEmpty()) return
  const size = new Vector3()
  const center = new Vector3()
  box.getSize(size)
  box.getCenter(center)
  const radius = Math.max(0.25, size.length() * 0.5)
  const dist = radius * 2.1
  camera.position.set(center.x + dist * 0.72, center.y + dist * 0.55, center.z + dist * 0.72)
  controls.target.copy(center)
  controls.update()
}

function loadModel() {
  if (!scene || !props.glbBase64) return
  const token = ++loadToken
  void loadGlbFromBase64(props.modelId, props.glbBase64)
    .then((cached) => {
      if (token !== loadToken || !scene) return
      if (modelGroup) {
        scene.remove(modelGroup)
        for (const m of ownedMaterials) m.dispose()
        ownedMaterials.length = 0
        modelGroup = null
      }
      const instance = instantiateSceneModel(cached, props.modelId)
      modelGroup = instance
      scene.add(instance)

      const names = new Set<string>()
      instance.traverse((obj) => {
        if (obj instanceof Mesh) {
          const nm = (obj.userData.meshName as string | undefined) || obj.name
          if (nm) names.add(nm)
        }
      })
      emit('meshesLoaded', [...names])
      syncModelVisualState()
      frameModel(instance)
    })
    .catch(() => {
      // Ignore parse failures during transient edits.
    })
}

function onPointerDown(ev: PointerEvent) {
  if (ev.button !== 0) return
  pointerDownPos = { x: ev.clientX, y: ev.clientY }
}

function onPointerUp(ev: PointerEvent) {
  if (!pointerDownPos || ev.button !== 0 || props.pickMode === 'none') {
    pointerDownPos = null
    return
  }
  const dist = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y)
  pointerDownPos = null
  if (dist > 5 || !renderer || !camera || !modelGroup) return

  const rect = renderer.domElement.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  pointerNdc.set(
    ((ev.clientX - rect.left) / rect.width) * 2 - 1,
    -((ev.clientY - rect.top) / rect.height) * 2 + 1,
  )
  raycaster.setFromCamera(pointerNdc, camera)
  const hits = raycaster.intersectObject(modelGroup, true)
  for (const hit of hits) {
    if (!(hit.object instanceof Mesh)) continue
    const meshName =
      (hit.object.userData.meshName as string | undefined) ||
      hit.object.name ||
      hit.object.parent?.name ||
      'Mesh'
    const n = new Vector3(0, 1, 0)
    if (hit.face) {
      normalMatrix.getNormalMatrix(hit.object.matrixWorld)
      n.copy(hit.face.normal).applyMatrix3(normalMatrix).normalize()
    }
    emit('meshPick', {
      meshName,
      point: [
        Math.round(hit.point.x * 1000) / 1000,
        Math.round(hit.point.y * 1000) / 1000,
        Math.round(hit.point.z * 1000) / 1000,
      ],
      normal: [
        Math.round(n.x * 1000) / 1000,
        Math.round(n.y * 1000) / 1000,
        Math.round(n.z * 1000) / 1000,
      ],
    })
    return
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

onMounted(() => {
  const host = hostRef.value
  if (!host) return

  scene = new Scene()
  scene.background = new Color('#eef0f4')

  camera = new PerspectiveCamera(45, 1, 0.01, 100)
  camera.position.set(2.5, 2.0, 2.5)

  renderer = new WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  host.appendChild(renderer.domElement)

  scene.add(new AmbientLight('#ffffff', 0.75))
  scene.add(new HemisphereLight('#ffffff', '#d9dde6', 0.45))
  const dir = new DirectionalLight('#ffffff', 1.15)
  dir.position.set(3, 5, 4)
  scene.add(dir)

  const grid = new GridHelper(10, 20, '#cbd5e1', '#e2e8f0')
  scene.add(grid)
  scene.add(mountsRoot)
  scene.add(zonesRoot)

  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.maxDistance = 40

  renderer.domElement.addEventListener('pointerdown', onPointerDown)
  renderer.domElement.addEventListener('pointerup', onPointerUp)

  if (typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => syncSize())
    resizeObserver.observe(host)
  }
  syncSize()
  loadModel()
  syncMounts()
  syncZones()

  const renderLoop = () => {
    rafId = requestAnimationFrame(renderLoop)
    controls?.update()
    if (renderer && scene && camera) {
      renderer.render(scene, camera)
    }
  }
  renderLoop()
})

watch(
  () => [props.modelId, props.glbBase64] as const,
  () => loadModel(),
)
watch(
  () => [props.surfaces, props.movingParts, props.selectedMeshName] as const,
  () => syncModelVisualState(),
  { deep: true },
)
watch(
  () => props.mountPoints,
  () => syncMounts(),
  { deep: true },
)
watch(
  () => props.zones,
  () => syncZones(),
  { deep: true },
)

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId)
  resizeObserver?.disconnect()
  if (renderer) {
    renderer.domElement.removeEventListener('pointerdown', onPointerDown)
    renderer.domElement.removeEventListener('pointerup', onPointerUp)
    renderer.dispose()
    renderer.domElement.remove()
  }
  controls?.dispose()
  for (const m of ownedMaterials) m.dispose()
  ownedMaterials.length = 0
  while (mountsRoot.children.length > 0) {
    const child = mountsRoot.children[0]!
    mountsRoot.remove(child)
    if (child instanceof Group) disposeOwnedVisual(child)
  }
  while (zonesRoot.children.length > 0) {
    const child = zonesRoot.children[0]!
    zonesRoot.remove(child)
    if (child instanceof Group) disposeOwnedVisual(child)
  }
})
</script>

<template>
  <div
    ref="hostRef"
    :class="['relative h-full w-full overflow-hidden', pickMode !== 'none' && 'cursor-crosshair']"
  />
</template>
