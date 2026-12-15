<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  CirkuViewport,
  type PartTransform,
  type SceneCameraPose,
  type Vec3,
  type ViewportPartItem,
  type ViewportPlacingSpec,
} from '@cirku/scene'
import ViewportCameraBar from '@/components/scene/ViewportCameraBar.vue'
import ViewportHintBar from '@/components/scene/ViewportHintBar.vue'
import ViewportToolbar from '@/components/scene/ViewportToolbar.vue'
import { createAddPartPayload } from '@/services/partPlacement'
import { getCatalogPart } from '@/services/partsCatalog'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const editorStore = useEditorStore()

const containerRef = ref<HTMLElement | null>(null)
const viewportRef = ref<InstanceType<typeof CirkuViewport> | null>(null)

const viewportParts = computed<ViewportPartItem[]>(() =>
  projectStore.project.parts.map((part) => {
    const catalog = getCatalogPart(part.partId)
    const rawColor = Object.hasOwn(part.properties, 'color')
      ? part.properties.color
      : catalog?.properties.color
    return {
      id: part.id,
      partId: part.partId,
      name: part.name,
      category: catalog?.category,
      modelUrl: catalog?.modelUrl,
      ledColor: typeof rawColor === 'string' ? rawColor : undefined,
      position: part.transform.position,
      rotation: part.transform.rotation,
      scale: part.transform.scale,
      visible: !editorStore.isPartHidden(part.id),
    }
  }),
)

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
  projectStore.run('move_part', { id, transform })
  editorStore.clearLiveTransform()
}

function onPartTransformEnd() {
  editorStore.clearLiveTransform()
}

function onPlacingPoseChange(pose: { position: Vec3; yawRad: number } | null) {
  editorStore.setPlacingLandingPose(pose)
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
    if (!req) return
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
  <div ref="containerRef" class="relative min-h-0 flex-1 overflow-hidden bg-cirku-viewport">
    <CirkuViewport
      ref="viewportRef"
      :camera="projectStore.project.scene.camera"
      :camera-request="editorStore.cameraRequest"
      :parts="viewportParts"
      :selected-part-id="editorStore.selectedPartId"
      :highlighted-pin="editorStore.hoveredPin"
      :active-tool="editorStore.activeTool"
      :grid-snap-m="projectStore.project.scene.gridSnapM"
      :placing="viewportPlacing"
      @camera-change="onCameraChange"
      @camera-move-start="editorStore.dismissCameraHint()"
      @select-part="editorStore.selectPart"
      @part-transform-preview="onPartTransformPreview"
      @part-transform-commit="onPartTransformCommit"
      @part-transform-end="onPartTransformEnd"
      @placing-pose-change="onPlacingPoseChange"
      @model-error="onModelError"
      @fps="editorStore.setFps"
    />

    <!-- Placing cursor tooltip -->
    <div
      v-if="placingTooltipStyle && placingCatalogPart"
      :style="placingTooltipStyle"
      class="pointer-events-none absolute z-20 flex items-center gap-1.5 rounded-lg bg-cirku-inverse/95 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap text-white shadow-md select-none"
    >
      <span class="font-semibold text-white">{{ placingCatalogPart.displayName }}</span>
      <span class="text-white/75">· Release to place · R rotate · Esc cancel</span>
    </div>

    <!-- Top-right camera presets + fullscreen -->
    <div class="pointer-events-none absolute top-3 right-3 z-10">
      <ViewportCameraBar />
    </div>

    <!-- Bottom-left counts chip -->
    <div
      class="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg border border-cirku-border bg-cirku-panel/95 px-2.5 py-1 text-xs font-medium text-cirku-muted shadow-sm backdrop-blur-xs select-none"
    >
      {{ countsLabel }}
    </div>

    <!-- Bottom-centre hint + floating toolbar -->
    <div
      class="pointer-events-none absolute right-0 bottom-3 left-0 z-10 flex flex-col items-center gap-2"
    >
      <ViewportHintBar />
      <ViewportToolbar />
    </div>
  </div>
</template>
