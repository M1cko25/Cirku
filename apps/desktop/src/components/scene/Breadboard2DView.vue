<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Maximize2 } from '@lucide/vue'
import { getWireJointKind, type WireJointKind } from '@cirku/parts/wire-joints'
import type { PinRef, Wire } from '@cirku/project-format'
import {
  BREADBOARD_HOLE_TOP_Y,
  LED_LENS_APPEARANCE,
  selectModeFromModifiers,
  type Vec3,
} from '@cirku/scene'
import {
  buildPart2DLayouts,
  buildRoundedWireSvgPath,
  buildWireSvgPathsWithHops,
  computeAutoFitViewBox,
  resolve2DPinCoords,
  wireEndMarkers2D,
  type Part2DLayout,
  type Pin2DLayout,
  type SvgViewBox,
  type Vec2Mm,
} from '@/services/breadboard2dLayout'
import { getCatalogPart, getEffectiveManifestCatalog } from '@/services/partsCatalog'
import {
  buildProjectNetsSummary,
  countSignalWires,
  formatPinHoverTooltip,
  pickAutoWireColor,
} from '@/services/wireService'

import { controlSourcePartId } from '@cirku/parts/sdk'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const svgRef = ref<SVGSVGElement | null>(null)
const cursorSvg = ref<Vec2Mm | null>(null)
const hoveredPin2d = ref<{
  partInstanceId: string
  pinId: string
  screenX: number
  screenY: number
} | null>(null)

const layouts = computed<Part2DLayout[]>(() =>
  buildPart2DLayouts(projectStore.parts.filter((p) => !editorStore.isPartHidden(p.id))),
)

// Render breadboards underneath components so plugged-in LEDs/resistors appear on top
const orderedLayouts = computed<Part2DLayout[]>(() => [
  ...layouts.value.filter((l) => l.isBreadboard),
  ...layouts.value.filter((l) => !l.isBreadboard && !l.mountedOn),
  // A mounted board is an outline on top of its board.
  ...layouts.value.filter((l) => l.mountedOn),
])

const viewBox = ref<SvgViewBox>(computeAutoFitViewBox(layouts.value))
let hasUserPanned = false

watch(
  () => projectStore.project.parts.length,
  () => {
    if (!hasUserPanned) {
      viewBox.value = computeAutoFitViewBox(layouts.value)
    }
  },
)

const viewBoxAttr = computed(
  () => `${viewBox.value.x} ${viewBox.value.y} ${viewBox.value.width} ${viewBox.value.height}`,
)

const projectNets = computed(() => buildProjectNetsSummary(projectStore.circuit))

const activeHighlightedNet = computed(() =>
  editorStore.highlightedNetId
    ? (projectNets.value.find((n) => n.id === editorStore.highlightedNetId) ?? null)
    : null,
)

const highlightedWireIdSet = computed(() => new Set(activeHighlightedNet.value?.wireIds ?? []))
const highlightedNetPinSet = computed(
  () =>
    new Set((activeHighlightedNet.value?.pins ?? []).map((p) => `${p.partInstanceId}:${p.pinId}`)),
)

/** Loose leads and screw terminals have no black housing (Wire Joints v1). */
function wireJointKindOf(pin: PinRef) {
  const part = projectStore.project.parts.find((p) => p.id === pin.partInstanceId)
  return part ? getWireJointKind(part.partId, pin.pinId) : null
}

function wireEndFill(wire: Wire, joint: WireJointKind | null): string {
  if (joint === 'lead') return wire.color
  const flat = wire.style === 'straight' || wire.style === 'bent'
  return flat || joint === 'screw' ? '#d4d4d8' : '#1c1c1f'
}

const renderedWires = computed(() => {
  const items = projectStore.wires
    .map((wire) => {
      const start = resolve2DPinCoords(layouts.value, wire.from)
      const end = resolve2DPinCoords(layouts.value, wire.to)
      if (!start || !end) return null
      const bendsMm: readonly (readonly [number, number])[] =
        wire.bends.length > 0
          ? wire.bends
          : (wire.bends3d ?? []).map((p) => [p[0] * 1000, p[2] * 1000] as const)
      return { wire, start, end, bends: bendsMm }
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
  // Newer wires jump over older ones where they cross (Wire Hop-overs v1).
  const paths = buildWireSvgPathsWithHops(items)
  return items.map((item, i) => ({
    wire: item.wire,
    path: paths[i]!,
    ends: wireEndMarkers2D(item.start, item.end, item.bends).map((marker, end) => ({
      ...marker,
      joint: wireJointKindOf(end === 0 ? item.wire.from : item.wire.to),
    })),
    selected: item.wire.id === editorStore.selectedWireId,
    highlighted: highlightedWireIdSet.value.has(item.wire.id),
  }))
})

const draftWirePath = computed<string | null>(() => {
  const draft = editorStore.draftWire
  if (!draft || simStore.isEditingLocked) return null
  const start = resolve2DPinCoords(layouts.value, draft.from)
  const end = hoveredPin2d.value
    ? resolve2DPinCoords(layouts.value, {
        partInstanceId: hoveredPin2d.value.partInstanceId,
        pinId: hoveredPin2d.value.pinId,
      })
    : cursorSvg.value
  if (!start || !end) return null
  const bendsMm = draft.bends3d.map((p) => [p[0] * 1000, p[2] * 1000] as const)
  return buildRoundedWireSvgPath(start, end, bendsMm)
})

const hoverTooltip = computed(() => {
  const h = hoveredPin2d.value
  if (!h) return null
  const part = projectStore.project.parts.find((p) => p.id === h.partInstanceId)
  const info = formatPinHoverTooltip(part, h.pinId)
  return {
    ...info,
    style: {
      left: `${Math.max(12, Math.round(h.screenX + 14))}px`,
      top: `${Math.max(12, Math.round(h.screenY - 46))}px`,
    },
  }
})

const badges2d = computed(() =>
  simStore.floatingBadges
    .map((b) => {
      const pos = resolve2DPinCoords(layouts.value, {
        partInstanceId: b.partInstanceId,
        pinId: b.pinId,
      })
      if (!pos) return null
      return { ...b, x: pos.x, y: pos.y }
    })
    .filter((b): b is NonNullable<typeof b> => b !== null),
)

function clientToSvg(clientX: number, clientY: number): Vec2Mm | null {
  const svg = svgRef.value
  if (!svg) return null
  const rect = svg.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  const scaleX = viewBox.value.width / rect.width
  const scaleY = viewBox.value.height / rect.height
  // preserveAspectRatio="xMidYMid meet"
  const scale = Math.max(scaleX, scaleY)
  const renderedW = viewBox.value.width / scale
  const renderedH = viewBox.value.height / scale
  const offsetX = (rect.width - renderedW) / 2
  const offsetY = (rect.height - renderedH) / 2
  return {
    x: viewBox.value.x + (clientX - rect.left - offsetX) * scale,
    y: viewBox.value.y + (clientY - rect.top - offsetY) * scale,
  }
}

let panState: { startX: number; startY: number; startBox: SvgViewBox } | null = null
let potDragState: { partId: string; startX: number; startRatio: number } | null = null
let activeButtonId: string | null = null

function onWheel(event: WheelEvent) {
  event.preventDefault()
  const pt = clientToSvg(event.clientX, event.clientY)
  if (!pt) return
  hasUserPanned = true
  const factor = event.deltaY > 0 ? 1.14 : 1 / 1.14
  const nextW = Math.min(900, Math.max(32, viewBox.value.width * factor))
  const nextH = Math.min(700, Math.max(24, viewBox.value.height * factor))
  const ratioW = nextW / viewBox.value.width
  const ratioH = nextH / viewBox.value.height
  viewBox.value = {
    x: pt.x - (pt.x - viewBox.value.x) * ratioW,
    y: pt.y - (pt.y - viewBox.value.y) * ratioH,
    width: nextW,
    height: nextH,
  }
}

function onSvgPointerDown(event: PointerEvent) {
  if (event.button === 2 || event.button === 1) {
    event.preventDefault()
    hasUserPanned = true
    panState = {
      startX: event.clientX,
      startY: event.clientY,
      startBox: { ...viewBox.value },
    }
    window.addEventListener('pointermove', onWindowPanMove)
    window.addEventListener('pointerup', onWindowPanUp)
    return
  }

  if (event.button !== 0) return
  if (editorStore.activeTool === 'wire' && editorStore.draftWire && !simStore.isEditingLocked) {
    const pt = clientToSvg(event.clientX, event.clientY)
    if (pt) {
      const bend3d: Vec3 = [pt.x / 1000, BREADBOARD_HOLE_TOP_Y + 0.015, pt.y / 1000]
      editorStore.addDraftWireBend(bend3d)
    }
    return
  }

  // Click empty canvas clears selection
  editorStore.selectPart(null)
  editorStore.selectWire(null)
}

function onSvgPointerMove(event: PointerEvent) {
  cursorSvg.value = clientToSvg(event.clientX, event.clientY)
}

function onWindowPanMove(event: PointerEvent) {
  if (!panState || !svgRef.value) return
  const rect = svgRef.value.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return
  const scale = Math.max(
    panState.startBox.width / rect.width,
    panState.startBox.height / rect.height,
  )
  const dx = (event.clientX - panState.startX) * scale
  const dy = (event.clientY - panState.startY) * scale
  viewBox.value = {
    ...panState.startBox,
    x: panState.startBox.x - dx,
    y: panState.startBox.y - dy,
  }
}

function onWindowPanUp() {
  window.removeEventListener('pointermove', onWindowPanMove)
  window.removeEventListener('pointerup', onWindowPanUp)
  panState = null
}

function onWindowButtonUp() {
  window.removeEventListener('pointerup', onWindowButtonUp)
  window.removeEventListener('pointercancel', onWindowButtonUp)
  if (activeButtonId) {
    const id = activeButtonId
    activeButtonId = null
    void simStore.setButtonPressed(id, false)
  }
}

function onWindowPotMove(event: PointerEvent) {
  if (!potDragState) return
  const delta = (event.clientX - potDragState.startX) / 120
  const next = Math.min(1, Math.max(0, Math.round((potDragState.startRatio + delta) * 100) / 100))
  void simStore.setPotRatio(potDragState.partId, next)
}

function onWindowPotUp() {
  window.removeEventListener('pointermove', onWindowPotMove)
  window.removeEventListener('pointerup', onWindowPotUp)
  window.removeEventListener('pointercancel', onWindowPotUp)
  potDragState = null
}

function onPartPointerDown(layout: Part2DLayout, event: PointerEvent) {
  if (event.button !== 0) return
  if (editorStore.activeTool === 'wire' && !simStore.isEditingLocked) return
  event.stopPropagation()

  if (simStore.isEditingLocked) {
    // A user's copy of an input part works like the original (Custom Controls v1, D).
    const source = controlSourcePartId(
      layout.partId,
      getEffectiveManifestCatalog().get(layout.partId),
    )
    if (source === 'button_6x6' || source === 'button_12x12') {
      activeButtonId = layout.part.id
      void simStore.setButtonPressed(layout.part.id, true)
      editorStore.selectPart(layout.part.id)
      window.addEventListener('pointerup', onWindowButtonUp)
      window.addEventListener('pointercancel', onWindowButtonUp)
      return
    }
    if (source === 'pot_rotary_10k' || source === 'pot_trimmer_10k') {
      potDragState = {
        partId: layout.part.id,
        startX: event.clientX,
        startRatio: simStore.getPotRatio(layout.part.id),
      }
      editorStore.selectPart(layout.part.id)
      window.addEventListener('pointermove', onWindowPotMove)
      window.addEventListener('pointerup', onWindowPotUp)
      window.addEventListener('pointercancel', onWindowPotUp)
      return
    }
    if (source === 'switch_toggle' || source === 'switch_slide') {
      void simStore.toggleSwitchPosition(layout.part.id)
      editorStore.selectPart(layout.part.id)
      return
    }
    if (source === 'touch_ttp223') {
      const mode = layout.part.properties.mode ?? 'momentary'
      if (mode === 'toggle') {
        void simStore.toggleTouchActive(layout.part.id)
      } else {
        void simStore.setTouchActive(layout.part.id, true)
        const release = () => {
          window.removeEventListener('pointerup', release)
          window.removeEventListener('pointercancel', release)
          void simStore.setTouchActive(layout.part.id, false)
        }
        window.addEventListener('pointerup', release)
        window.addEventListener('pointercancel', release)
      }
      editorStore.selectPart(layout.part.id)
      return
    }
  }

  // Single select as before; Shift adds and Ctrl removes (box select is 3D-only, ADR-063).
  const mode = selectModeFromModifiers(event)
  if (mode === 'replace') editorStore.selectPart(layout.part.id)
  else editorStore.updatePartSelection([layout.part.id], mode)
}

function onWireClick(wireId: string, event: MouseEvent) {
  if (editorStore.activeTool === 'wire' && !simStore.isEditingLocked) return
  event.stopPropagation()
  editorStore.selectWire(wireId)
}

function onPinEnter(partInstanceId: string, pinId: string, event: PointerEvent) {
  const rect = svgRef.value?.getBoundingClientRect()
  const sx = rect ? event.clientX - rect.left : event.clientX
  const sy = rect ? event.clientY - rect.top : event.clientY
  hoveredPin2d.value = { partInstanceId, pinId, screenX: sx, screenY: sy }
  editorStore.setHoveredPin(partInstanceId, pinId)
}

function onPinLeave(partInstanceId: string, pinId: string) {
  if (hoveredPin2d.value?.partInstanceId === partInstanceId && hoveredPin2d.value.pinId === pinId) {
    hoveredPin2d.value = null
  }
  if (
    editorStore.hoveredPin?.partInstanceId === partInstanceId &&
    editorStore.hoveredPin.pinId === pinId
  ) {
    editorStore.clearHoveredPin()
  }
}

function onPinClick(partInstanceId: string, pinId: string, event: PointerEvent) {
  if (event.button !== 0) return
  if (editorStore.activeTool !== 'wire' || simStore.isEditingLocked) return
  event.stopPropagation()

  const refPin: PinRef = { partInstanceId, pinId }
  const draft = editorStore.draftWire
  if (!draft) {
    const color = pickAutoWireColor({
      from: refPin,
      parts: projectStore.project.parts,
      existingSignalWireCount: countSignalWires(projectStore.project.wires),
    })
    editorStore.startDraftWire(refPin, color)
    return
  }

  if (draft.from.partInstanceId === partInstanceId && draft.from.pinId === pinId) return

  const color = pickAutoWireColor({
    from: draft.from,
    to: refPin,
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
    to: refPin,
    color,
    style: 'curved',
    bends: bends2d,
    bends3d: draft.bends3d,
  })
  editorStore.cancelDraftWire()
  editorStore.selectWire(wireId)
}

function resetFit() {
  hasUserPanned = false
  viewBox.value = computeAutoFitViewBox(layouts.value)
}

function ledHexForPart(layout: Part2DLayout): string {
  const catalog = getCatalogPart(layout.partId)
  const raw = Object.hasOwn(layout.part.properties, 'color')
    ? layout.part.properties.color
    : catalog?.properties.color
  const key = typeof raw === 'string' ? raw.toLowerCase() : 'red'
  return LED_LENS_APPEARANCE[key]?.hex ?? '#d01f19'
}

function pinFillColor(pin: Pin2DLayout, partInstanceId: string): string {
  const key = `${partInstanceId}:${pin.pinId}`
  if (
    highlightedNetPinSet.value.has(key) ||
    (editorStore.hoveredPin?.partInstanceId === partInstanceId &&
      editorStore.hoveredPin.pinId === pin.pinId)
  ) {
    return '#e0501f'
  }
  switch (pin.type) {
    case 'power':
      return '#dc2626'
    case 'gnd':
      return '#18181b'
    case 'analog':
      return '#16a34a'
    case 'digital':
      return '#2563eb'
    default:
      return '#52525b'
  }
}

function resistorLabel(layout: Part2DLayout): string {
  const r = layout.part.properties.resistance
  const val = typeof r === 'number' ? r : 1000
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`
  if (val >= 1000) return `${val / 1000}k`
  return `${val}Ω`
}
</script>

<template>
  <div class="relative h-full w-full overflow-hidden bg-[#f4f5f7] select-none" @contextmenu.prevent>
    <svg
      ref="svgRef"
      :viewBox="viewBoxAttr"
      preserveAspectRatio="xMidYMid meet"
      aria-label="2D Breadboard wiring view"
      :class="[
        'h-full w-full',
        editorStore.activeTool === 'wire' && !simStore.isEditingLocked
          ? 'cursor-crosshair'
          : 'cursor-default',
      ]"
      @wheel="onWheel"
      @pointerdown="onSvgPointerDown"
      @pointermove="onSvgPointerMove"
    >
      <defs>
        <pattern id="cirku-2d-grid-minor" width="2.54" height="2.54" patternUnits="userSpaceOnUse">
          <path d="M 2.54 0 L 0 0 0 2.54" fill="none" stroke="#e4e4e7" stroke-width="0.16" />
        </pattern>
        <pattern id="cirku-2d-grid-major" width="25.4" height="25.4" patternUnits="userSpaceOnUse">
          <rect width="25.4" height="25.4" fill="url(#cirku-2d-grid-minor)" />
          <path d="M 25.4 0 L 0 0 0 25.4" fill="none" stroke="#d4d4d8" stroke-width="0.32" />
        </pattern>
      </defs>

      <!-- Infinite metric 2.54 mm grid -->
      <rect
        :x="viewBox.x - viewBox.width"
        :y="viewBox.y - viewBox.height"
        :width="viewBox.width * 3"
        :height="viewBox.height * 3"
        fill="url(#cirku-2d-grid-major)"
      />

      <!-- Parts & Breadboards -->
      <g
        v-for="layout in orderedLayouts"
        :key="layout.part.id"
        :transform="`translate(${layout.cx} ${layout.cy}) rotate(${-layout.yawDeg})`"
        @pointerdown="onPartPointerDown(layout, $event)"
      >
        <!-- Mounted expansion board: an outline with its name on top of its board -->
        <template v-if="layout.mountedOn">
          <rect
            :x="-layout.widthMm / 2"
            :y="-layout.heightMm / 2"
            :width="layout.widthMm"
            :height="layout.heightMm"
            rx="1.8"
            fill="none"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#f59e0b'"
            :stroke-width="editorStore.isPartSelected(layout.part.id) ? 0.9 : 0.6"
            stroke-dasharray="2.4 1.2"
            data-testid="mounted-outline"
          />
          <text
            x="0"
            :y="-layout.heightMm / 2 + 3.6"
            text-anchor="middle"
            font-size="3"
            font-weight="600"
            fill="#fbbf24"
            class="pointer-events-none"
          >
            {{ layout.part.name }}
          </text>
          <!-- Pins that are not on the host's header (terminals, servo headers) -->
          <circle
            v-for="pin in layout.pins.filter((p) => !p.onHost)"
            :key="pin.pinId"
            :cx="pin.lx"
            :cy="pin.ly"
            r="0.95"
            :fill="pinFillColor(pin, layout.part.id)"
            stroke="#ffffff"
            stroke-width="0.28"
            class="cursor-pointer"
            @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
            @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
            @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
          />
        </template>

        <!-- Breadboard 2D graphic -->
        <template v-else-if="layout.isBreadboard">
          <rect
            :x="-layout.widthMm / 2"
            :y="-layout.heightMm / 2"
            :width="layout.widthMm"
            :height="layout.heightMm"
            rx="2"
            fill="#faf8f3"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#d4d4d8'"
            :stroke-width="editorStore.isPartSelected(layout.part.id) ? 0.9 : 0.45"
          />
          <!-- Center DIP trough -->
          <rect
            :x="-layout.widthMm / 2 + 2"
            y="-1.4"
            :width="layout.widthMm - 4"
            height="2.8"
            rx="0.6"
            fill="#eceae4"
          />
          <!-- Power rail lines on 400 / 830 breadboards -->
          <template v-if="layout.partId !== 'breadboard_170'">
            <line
              :x1="-layout.widthMm / 2 + 3"
              :x2="layout.widthMm / 2 - 3"
              y1="-25.7"
              y2="-25.7"
              stroke="#2563eb"
              stroke-width="0.4"
            />
            <line
              :x1="-layout.widthMm / 2 + 3"
              :x2="layout.widthMm / 2 - 3"
              y1="-20.0"
              y2="-20.0"
              stroke="#dc2626"
              stroke-width="0.4"
            />
            <line
              :x1="-layout.widthMm / 2 + 3"
              :x2="layout.widthMm / 2 - 3"
              y1="20.0"
              y2="20.0"
              stroke="#dc2626"
              stroke-width="0.4"
            />
            <line
              :x1="-layout.widthMm / 2 + 3"
              :x2="layout.widthMm / 2 - 3"
              y1="25.7"
              y2="25.7"
              stroke="#2563eb"
              stroke-width="0.4"
            />
          </template>

          <!-- Interactive breadboard holes -->
          <circle
            v-for="pin in layout.pins"
            :key="pin.pinId"
            :cx="pin.lx"
            :cy="pin.ly"
            :r="
              highlightedNetPinSet.has(`${layout.part.id}:${pin.pinId}`) ||
              (editorStore.hoveredPin?.partInstanceId === layout.part.id &&
                editorStore.hoveredPin.pinId === pin.pinId)
                ? 0.9
                : 0.55
            "
            :fill="
              highlightedNetPinSet.has(`${layout.part.id}:${pin.pinId}`) ||
              (editorStore.hoveredPin?.partInstanceId === layout.part.id &&
                editorStore.hoveredPin.pinId === pin.pinId)
                ? '#e0501f'
                : '#3f3f46'
            "
            class="cursor-pointer"
            @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
            @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
            @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
          />
        </template>

        <!-- LED 2D symbol with dynamic glow -->
        <template v-else-if="layout.partId === 'led_5mm' || layout.partId === 'led_3mm'">
          <circle
            v-if="(simStore.ledBrightnessByPartId[layout.part.id] ?? 0) > 0.01"
            cx="0"
            cy="0"
            :r="4.2 + (simStore.ledBrightnessByPartId[layout.part.id] ?? 0) * 3.5"
            :fill="ledHexForPart(layout)"
            :fill-opacity="0.18 + (simStore.ledBrightnessByPartId[layout.part.id] ?? 0) * 0.35"
          />
          <circle
            cx="0"
            cy="0"
            :r="layout.partId === 'led_5mm' ? 2.6 : 1.8"
            :fill="ledHexForPart(layout)"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#27272a'"
            :stroke-width="editorStore.isPartSelected(layout.part.id) ? 0.7 : 0.35"
          />
          <circle
            v-for="pin in layout.pins"
            :key="pin.pinId"
            :cx="pin.lx"
            :cy="pin.ly"
            r="0.7"
            :fill="pinFillColor(pin, layout.part.id)"
            class="cursor-pointer"
            @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
            @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
            @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
          />
        </template>

        <!-- Resistor 2D symbol -->
        <template v-else-if="layout.partId === 'resistor'">
          <line x1="-5.08" y1="0" x2="5.08" y2="0" stroke="#71717a" stroke-width="0.6" />
          <rect
            x="-3.4"
            y="-1.3"
            width="6.8"
            height="2.6"
            rx="0.9"
            fill="#e5c89b"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#8c6d46'"
            stroke-width="0.4"
          />
          <text
            x="0"
            y="0.55"
            text-anchor="middle"
            font-size="1.6"
            font-family="monospace"
            fill="#18181b"
          >
            {{ resistorLabel(layout) }}
          </text>
          <circle
            v-for="pin in layout.pins"
            :key="pin.pinId"
            :cx="pin.lx"
            :cy="pin.ly"
            r="0.7"
            :fill="pinFillColor(pin, layout.part.id)"
            class="cursor-pointer"
            @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
            @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
            @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
          />
        </template>

        <!-- Tactile push button 2D symbol -->
        <template v-else-if="layout.partId === 'button_6x6' || layout.partId === 'button_12x12'">
          <rect
            x="-3.5"
            y="-3.5"
            width="7"
            height="7"
            rx="0.8"
            fill="#e4e4e7"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#52525b'"
            stroke-width="0.45"
          />
          <circle
            cx="0"
            cy="0"
            r="2.1"
            :fill="simStore.pressedButtonIds.has(layout.part.id) ? '#e0501f' : '#27272a'"
            class="cursor-pointer"
          />
          <circle
            v-for="pin in layout.pins"
            :key="pin.pinId"
            :cx="pin.lx"
            :cy="pin.ly"
            r="0.7"
            :fill="pinFillColor(pin, layout.part.id)"
            class="cursor-pointer"
            @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
            @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
            @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
          />
        </template>

        <!-- Potentiometer 2D symbol -->
        <template
          v-else-if="layout.partId === 'pot_rotary_10k' || layout.partId === 'pot_trimmer_10k'"
        >
          <circle
            cx="0"
            cy="0"
            r="5.5"
            fill="#f4f4f5"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#52525b'"
            stroke-width="0.5"
          />
          <g :transform="`rotate(${(simStore.getPotRatio(layout.part.id) - 0.5) * 270})`">
            <circle cx="0" cy="0" r="3.4" fill="#27272a" />
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="-3.1"
              stroke="#e0501f"
              stroke-width="0.7"
              stroke-linecap="round"
            />
          </g>
          <circle
            v-for="pin in layout.pins"
            :key="pin.pinId"
            :cx="pin.lx"
            :cy="pin.ly"
            r="0.75"
            :fill="pinFillColor(pin, layout.part.id)"
            class="cursor-pointer"
            @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
            @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
            @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
          />
        </template>

        <!-- SPDT Toggle / Slide switch 2D symbol -->
        <template v-else-if="layout.partId === 'switch_toggle' || layout.partId === 'switch_slide'">
          <rect
            x="-5.8"
            y="-2.4"
            width="11.6"
            height="4.8"
            rx="0.9"
            fill="#e4e4e7"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#52525b'"
            stroke-width="0.45"
          />
          <rect
            :x="simStore.getSwitchPosition(layout.part.id) === 0 ? -4.4 : 0.4"
            y="-1.4"
            width="4.0"
            height="2.8"
            rx="0.5"
            :fill="simStore.getSwitchPosition(layout.part.id) === 1 ? '#e0501f' : '#27272a'"
            class="cursor-pointer"
          />
          <circle
            v-for="pin in layout.pins"
            :key="pin.pinId"
            :cx="pin.lx"
            :cy="pin.ly"
            r="0.7"
            :fill="pinFillColor(pin, layout.part.id)"
            class="cursor-pointer"
            @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
            @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
            @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
          />
        </template>

        <!-- 4-way DIP switch 2D symbol -->
        <template v-else-if="layout.partId === 'dip_switch_4'">
          <rect
            x="-5.4"
            y="-4.2"
            width="10.8"
            height="8.4"
            rx="0.8"
            fill="#dc2626"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#7f1d1d'"
            stroke-width="0.45"
          />
          <g
            v-for="(on, idx) in simStore.getDipState(layout.part.id)"
            :key="idx"
            class="cursor-pointer"
            @pointerdown.stop="
              simStore.isEditingLocked && void simStore.toggleDipSwitch(layout.part.id, idx)
            "
          >
            <rect
              :x="-4.4 + idx * 2.54"
              y="-2.2"
              width="1.4"
              height="4.4"
              rx="0.3"
              fill="#450a0a"
            />
            <rect
              :x="-4.3 + idx * 2.54"
              :y="on ? -2.0 : 0.2"
              width="1.2"
              height="1.8"
              rx="0.2"
              :fill="on ? '#fafafa' : '#d4d4d8'"
            />
          </g>
          <circle
            v-for="pin in layout.pins"
            :key="pin.pinId"
            :cx="pin.lx"
            :cy="pin.ly"
            r="0.65"
            :fill="pinFillColor(pin, layout.part.id)"
            class="cursor-pointer"
            @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
            @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
            @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
          />
        </template>

        <!-- Boards (Uno, Nano, Mega, ESP32, Pico, Pi) & generic parts -->
        <template v-else>
          <rect
            :x="-layout.widthMm / 2"
            :y="-layout.heightMm / 2"
            :width="layout.widthMm"
            :height="layout.heightMm"
            rx="1.8"
            :fill="layout.partId === 'uno' || layout.partId === 'mega2560' ? '#0f766e' : '#334155'"
            :stroke="editorStore.isPartSelected(layout.part.id) ? '#e0501f' : '#1e293b'"
            :stroke-width="editorStore.isPartSelected(layout.part.id) ? 1.0 : 0.5"
          />
          <!-- USB connector silhouette on left edge for Uno -->
          <rect
            v-if="layout.partId === 'uno'"
            :x="-layout.widthMm / 2 - 2"
            y="-17"
            width="10"
            height="11"
            rx="0.8"
            fill="#cbd5e1"
            stroke="#64748b"
            stroke-width="0.35"
          />
          <!-- Onboard L13 LED indicator on Uno -->
          <circle
            v-if="layout.partId === 'uno'"
            cx="-10"
            cy="-14"
            r="1.3"
            :fill="
              (simStore.boardLedsByPartId[layout.part.id]?.l13 ?? 0) > 0.05 ? '#f59e0b' : '#1e293b'
            "
          />
          <text x="0" y="1.2" text-anchor="middle" font-size="3.4" font-weight="600" fill="#f8fafc">
            {{ layout.part.name }}
          </text>

          <!-- Labelled board pins -->
          <g v-for="pin in layout.pins" :key="pin.pinId">
            <circle
              :cx="pin.lx"
              :cy="pin.ly"
              r="0.95"
              :fill="pinFillColor(pin, layout.part.id)"
              stroke="#ffffff"
              stroke-width="0.28"
              class="cursor-pointer"
              @pointerenter="onPinEnter(layout.part.id, pin.pinId, $event)"
              @pointerleave="onPinLeave(layout.part.id, pin.pinId)"
              @pointerdown="onPinClick(layout.part.id, pin.pinId, $event)"
            />
            <text
              :x="pin.lx"
              :y="pin.ly < 0 ? pin.ly + 2.2 : pin.ly - 2.2"
              :text-anchor="pin.ly < 0 ? 'end' : 'start'"
              dominant-baseline="middle"
              :transform="`rotate(-90 ${pin.lx} ${pin.ly < 0 ? pin.ly + 2.2 : pin.ly - 2.2})`"
              font-size="1.6"
              font-family="monospace"
              fill="#e2e8f0"
              class="pointer-events-none"
            >
              {{ pin.pinId.length <= 5 ? pin.pinId : pin.label }}
            </text>
          </g>
        </template>
      </g>

      <!-- Wires with rounded bends -->
      <g>
        <g v-for="item in renderedWires" :key="item.wire.id">
          <!-- Selection / net halo -->
          <path
            v-if="item.selected || item.highlighted"
            :d="item.path"
            fill="none"
            :stroke="item.selected ? '#e0501f' : item.wire.color"
            stroke-opacity="0.35"
            stroke-width="3.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <!-- Main wire stroke -->
          <path
            :d="item.path"
            fill="none"
            :stroke="item.wire.color"
            :stroke-width="item.selected || item.highlighted ? 1.85 : 1.35"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="cursor-pointer"
            @click="onWireClick(item.wire.id, $event)"
          />
          <!-- Dupont housings at both ends (Jumper Wires v1) -->
          <rect
            v-for="(m, i) in item.ends"
            :key="i"
            :x="item.wire.style === 'straight' || item.wire.style === 'bent' ? -0.8 : -1.8"
            y="-0.9"
            :width="item.wire.style === 'straight' || item.wire.style === 'bent' ? 1.6 : 3.6"
            height="1.8"
            rx="0.3"
            :fill="wireEndFill(item.wire, m.joint)"
            :stroke="item.selected ? '#e0501f' : '#52525b'"
            stroke-width="0.25"
            :transform="`translate(${m.x} ${m.y}) rotate(${m.angleDeg})`"
            class="pointer-events-none"
          />
        </g>

        <!-- Dashed draft wire -->
        <path
          v-if="draftWirePath && editorStore.draftWire"
          :d="draftWirePath"
          fill="none"
          :stroke="editorStore.draftWire.color"
          stroke-width="1.4"
          stroke-dasharray="2.4 1.6"
          stroke-linecap="round"
          class="pointer-events-none"
        />
      </g>

      <!-- Live floating pin badges in 2D -->
      <g v-for="badge in badges2d" :key="badge.id" class="pointer-events-none">
        <rect
          :x="badge.x - 10"
          :y="badge.y - 7.5"
          width="20"
          height="4.8"
          rx="1.2"
          :fill="badge.tone === 'high' ? '#16a34a' : '#18181b'"
        />
        <text
          :x="badge.x"
          :y="badge.y - 4.3"
          text-anchor="middle"
          font-size="2.3"
          font-family="monospace"
          font-weight="700"
          fill="#ffffff"
        >
          {{ badge.text }}
        </text>
      </g>
    </svg>

    <!-- Top-right Fit button -->
    <div class="pointer-events-auto absolute top-3 right-3 z-10 flex items-center gap-1">
      <button
        type="button"
        title="Fit all parts in 2D view"
        aria-label="Fit 2D view"
        class="inline-flex h-7 items-center gap-1 rounded-lg border border-cirku-border bg-cirku-panel/95 px-2 text-xs font-medium text-cirku-text shadow-sm backdrop-blur-xs transition-colors hover:bg-cirku-subtle"
        @click="resetFit"
      >
        <Maximize2 class="size-3.5 text-cirku-muted" />
        <span>Fit</span>
      </button>
    </div>

    <!-- Dark pin hover tooltip -->
    <div
      v-if="hoverTooltip"
      :style="hoverTooltip.style"
      class="pointer-events-none absolute z-20 flex flex-col rounded-lg bg-cirku-inverse/95 px-2.5 py-1.5 text-[11px] whitespace-nowrap text-white shadow-md select-none"
    >
      <span class="font-semibold text-white">{{ hoverTooltip.title }}</span>
      <span v-if="hoverTooltip.detail" class="text-[10px] text-white/75">
        {{ hoverTooltip.detail }}
      </span>
    </div>
  </div>
</template>
