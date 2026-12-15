<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef, watch } from 'vue'
import { useLoop, useTres } from '@tresjs/core'
import {
  type DirectionalLight,
  MOUSE,
  PerspectiveCamera,
  PlaneGeometry,
  ShadowMaterial,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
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
} from './camera'
import { SCENE_DEFAULTS } from './defaults'
import { createMetricGridMaterial } from './gridMaterial'

const props = defineProps<{
  camera: SceneCameraPose
  cameraRequest: ViewportCameraRequest | null
  parts: readonly ViewportPartItem[]
  selectedPartId: string | null
}>()

const emit = defineEmits<{
  cameraChange: [pose: SceneCameraPose]
  cameraMoveStart: []
  selectPart: [id: string | null]
  fps: [fps: number]
}>()

const { camera: activeCamera, renderer } = useTres()
const { onBeforeRender } = useLoop()

const keyLight = shallowRef<DirectionalLight | null>(null)
const gridGeometry = new PlaneGeometry(SCENE_DEFAULTS.gridPlaneSizeM, SCENE_DEFAULTS.gridPlaneSizeM)
const gridMaterial = createMetricGridMaterial()
const shadowPlaneGeometry = new PlaneGeometry(4, 4)
const shadowPlaneMaterial = new ShadowMaterial({ opacity: 0.12 })

const visibleParts = computed(() => props.parts.filter((p) => p.visible))

let controls: OrbitControls | null = null
let resizeObserver: ResizeObserver | null = null
let activePreset: SceneCameraPreset = props.camera.preset
let isApplyingExternalPose = false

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
}

watch(
  activeCamera,
  (cam) => {
    if (cam && !controls) setupControls()
  },
  { immediate: true },
)

onMounted(() => {
  setupControls()
  if (keyLight.value) {
    keyLight.value.shadow.mapSize.set(1024, 1024)
  }
  const parent = renderer.domElement.parentElement
  if (parent && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => syncViewportSize())
    resizeObserver.observe(parent)
  }
  syncViewportSize()
})

function vec3Near(a: Vec3, b: Vec3): boolean {
  return (
    Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3 && Math.abs(a[2] - b[2]) < 1e-3
  )
}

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

function onPartClick(id: string, event: { stopPropagation?: () => void }) {
  event.stopPropagation?.()
  emit('selectPart', id)
}

function onFloorClick() {
  if (props.selectedPartId !== null) {
    emit('selectPart', null)
  }
}

onBeforeUnmount(() => {
  off()
  resizeObserver?.disconnect()
  resizeObserver = null
  controls?.dispose()
  controls = null
  gridGeometry.dispose()
  gridMaterial.dispose()
  shadowPlaneGeometry.dispose()
  shadowPlaneMaterial.dispose()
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
    @click="onFloorClick"
  />

  <!-- Shadow catcher directly beneath the grid -->
  <TresMesh
    :geometry="shadowPlaneGeometry"
    :material="shadowPlaneMaterial"
    :rotation="[-Math.PI / 2, 0, 0]"
    :position="[0, -0.0003, 0]"
    receive-shadow
  />

  <!-- Lightweight proxy meshes for placed parts until GLB loading arrives in step 1.4 -->
  <TresGroup
    v-for="part in visibleParts"
    :key="part.id"
    :position="part.position"
    :quaternion="part.rotation"
    :scale="[part.scale, part.scale, part.scale]"
  >
    <TresMesh
      :position="[0, 0.008, 0]"
      cast-shadow
      receive-shadow
      @click="onPartClick(part.id, $event)"
    >
      <TresBoxGeometry :args="[0.055, 0.016, 0.04]" />
      <TresMeshStandardMaterial
        :color="part.id === selectedPartId ? '#e0501f' : '#256b7a'"
        :roughness="0.45"
        :metalness="0.1"
      />
    </TresMesh>
  </TresGroup>
</template>
