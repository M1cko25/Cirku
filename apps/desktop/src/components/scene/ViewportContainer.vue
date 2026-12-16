<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  CirkuViewport,
  type PartTransform,
  type SceneCameraPose,
  type Vec3,
  type ViewportPartItem,
  type ViewportPinHighlight,
  type ViewportPinPick,
  type ViewportPlacingSpec,
  type ViewportProjectedBadge,
  type ViewportWireItem,
} from '@cirku/scene'
import Breadboard2DView from '@/components/scene/Breadboard2DView.vue'
import ViewportCameraBar from '@/components/scene/ViewportCameraBar.vue'
import ViewportHintBar from '@/components/scene/ViewportHintBar.vue'
import ViewportToolbar from '@/components/scene/ViewportToolbar.vue'
import { createAddPartPayload } from '@/services/partPlacement'
import { getCatalogPart } from '@/services/partsCatalog'
import {
  buildProjectNetsSummary,
  countSignalWires,
  formatPinHoverTooltip,
  pickAutoWireColor,
} from '@/services/wireService'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const containerRef = ref<HTMLElement | null>(null)
const viewportRef = ref<InstanceType<typeof CirkuViewport> | null>(null)
const projectedBadges = ref<ViewportProjectedBadge[]>([])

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
      ledBrightness: simStore.ledBrightnessByPartId[part.id] ?? 0,
      boardLeds: simStore.boardLedsByPartId[part.id],
      pressed: simStore.pressedButtonIds.has(part.id),
      potRatio: simStore.getPotRatio(part.id),
      position: part.transform.position,
      rotation: part.transform.rotation,
      scale: part.transform.scale,
      visible: !editorStore.isPartHidden(part.id),
    }
  }),
)

const viewportWires = computed<ViewportWireItem[]>(() =>
  projectStore.project.wires.map((wire) => ({
    id: wire.id,
    from: wire.from,
    to: wire.to,
    color: wire.color,
    style: wire.style ?? 'curved',
    bends3d: wire.bends3d ?? [],
  })),
)

const projectNets = computed(() => buildProjectNetsSummary(projectStore.project))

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

const hoveredPinTooltip = computed(() => {
  const pick = editorStore.hoveredWirePin
  if (!pick) return null
  const part = projectStore.project.parts.find((p) => p.id === pick.partInstanceId)
  const info = formatPinHoverTooltip(part, pick.pinId)
  const el = containerRef.value
  const maxW = el ? el.clientWidth : 800
  const maxH = el ? el.clientHeight : 500
  const left = Math.min(Math.max(pick.screenX + 14, 12), Math.max(12, maxW - 280))
  const top = Math.min(Math.max(pick.screenY - 46, 12), Math.max(12, maxH - 56))
  return {
    ...info,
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
  projectStore.run('move_part', { id, transform })
  editorStore.clearLiveTransform()
}

function onPartTransformEnd() {
  editorStore.clearLiveTransform()
}

function onPlacingPoseChange(pose: { position: Vec3; yawRad: number } | null) {
  editorStore.setPlacingLandingPose(pose)
}

function onPinHover(pick: ViewportPinPick | null) {
  editorStore.setHoveredWirePin(pick)
}

function onWireStart(pick: ViewportPinPick) {
  if (simStore.isEditingLocked) return
  const from = { partInstanceId: pick.partInstanceId, pinId: pick.pinId }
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

function onButtonPress(partInstanceId: string, pressed: boolean) {
  void simStore.setButtonPressed(partInstanceId, pressed)
}

function onPotChange(partInstanceId: string, ratio: number) {
  void simStore.setPotRatio(partInstanceId, ratio)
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
  <div ref="containerRef" class="relative flex min-h-0 flex-1 overflow-hidden bg-cirku-viewport">
    <!-- 3D Pane (shown in '3d' and 'split' modes) -->
    <div
      v-if="editorStore.viewMode === '3d' || editorStore.viewMode === 'split'"
      class="relative min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      <CirkuViewport
        ref="viewportRef"
        :camera="projectStore.project.scene.camera"
        :camera-request="editorStore.cameraRequest"
        :parts="viewportParts"
        :wires="viewportWires"
        :selected-part-id="editorStore.selectedPartId"
        :selected-wire-id="editorStore.selectedWireId"
        :highlighted-pin="editorStore.hoveredPin"
        :highlighted-wire-ids="highlightedWireIds"
        :highlighted-net-pins="highlightedNetPins"
        :draft-wire="editorStore.draftWire"
        :floating-badges="simStore.floatingBadges"
        :active-tool="editorStore.activeTool"
        :grid-snap-m="projectStore.project.scene.gridSnapM"
        :placing="viewportPlacing"
        :locked="simStore.isEditingLocked"
        @camera-change="onCameraChange"
        @camera-move-start="editorStore.dismissCameraHint()"
        @select-part="editorStore.selectPart"
        @select-wire="editorStore.selectWire"
        @pin-hover="onPinHover"
        @wire-start="onWireStart"
        @wire-add-bend="onWireAddBend"
        @wire-finish="onWireFinish"
        @button-press="onButtonPress"
        @pot-change="onPotChange"
        @projected-badges="onProjectedBadges"
        @part-transform-preview="onPartTransformPreview"
        @part-transform-commit="onPartTransformCommit"
        @part-transform-end="onPartTransformEnd"
        @placing-pose-change="onPlacingPoseChange"
        @model-error="onModelError"
        @fps="editorStore.setFps"
      />

      <!-- Live floating pin change badges (2.5, 04-running-serial.png) -->
      <div
        v-for="badge in projectedBadges"
        :key="badge.id"
        :style="{ left: `${badge.screenX}px`, top: `${badge.screenY}px` }"
        :class="[
          'pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap shadow-sm select-none',
          badge.tone === 'high'
            ? 'bg-status-run text-white'
            : badge.tone === 'info'
              ? 'bg-status-info text-white'
              : 'bg-cirku-inverse/90 text-white',
        ]"
      >
        {{ badge.text }}
      </div>

      <!-- Dark pin/hole hover tooltip (Wire tool) -->
      <div
        v-if="hoveredPinTooltip"
        :style="hoveredPinTooltip.style"
        class="pointer-events-none absolute z-20 flex flex-col rounded-lg bg-cirku-inverse/95 px-2.5 py-1.5 text-[11px] whitespace-nowrap text-white shadow-md select-none"
      >
        <span class="font-semibold text-white">{{ hoveredPinTooltip.title }}</span>
        <span v-if="hoveredPinTooltip.detail" class="text-[10px] text-white/75">
          {{ hoveredPinTooltip.detail }}
        </span>
      </div>

      <!-- Top-right camera presets + fullscreen (3D view) -->
      <div class="pointer-events-none absolute top-3 right-3 z-10">
        <ViewportCameraBar />
      </div>
    </div>

    <!-- 2D Breadboard SVG Pane (shown in 'breadboard' and 'split' modes, ADR-013) -->
    <div
      v-if="editorStore.viewMode === 'breadboard' || editorStore.viewMode === 'split'"
      :class="[
        'relative min-h-0 min-w-0 flex-1 overflow-hidden',
        editorStore.viewMode === 'split' ? 'border-l border-cirku-border' : '',
      ]"
    >
      <Breadboard2DView />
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
      <span class="text-white/75">· Release to place · R rotate · Esc cancel</span>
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
      <ViewportHintBar v-if="editorStore.viewMode !== 'breadboard'" />
      <ViewportToolbar :locked="simStore.isEditingLocked" />
    </div>
  </div>
</template>
