<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertTriangle, Copy, Trash2 } from '@lucide/vue'
import { isHoseSourcePart, type PartInstance } from '@cirku/project-format'
import { RFID_CARD_PART_IDS, RFID_READER_PART_ID } from '@cirku/parts'
import { CONTROL_VALUES_PROPERTY, controlSourcePartId, trimmersOf } from '@cirku/parts/sdk'
import { clampAboveFloor, quaternionToYawDeg, yawDegToQuaternion } from '@cirku/scene'
import ManualLink from '@/components/common/ManualLink.vue'
import BenchSupplyOutputSection from '@/components/inspector/BenchSupplyOutputSection.vue'
import LiveReadingTile from '@/components/inspector/LiveReadingTile.vue'
import LogicIcSection from '@/components/inspector/LogicIcSection.vue'
import MountSection from '@/components/inspector/MountSection.vue'
import CameraSection from '@/components/inspector/CameraSection.vue'
import { useCameraStore } from '@/stores/camera'
import CustomControlsSection from '@/components/inspector/CustomControlsSection.vue'
import TrimmersSection from '@/components/inspector/TrimmersSection.vue'
import RfidSection from '@/components/inspector/RfidSection.vue'
import SensorCurveSection from '@/components/inspector/SensorCurveSection.vue'
import { sensorFieldsOf } from '@/services/sensorCurves/sensorCurveUi'
import NetworkInspectorSection from '@/components/inspector/NetworkInspectorSection.vue'
import PartPinsSection from '@/components/inspector/PartPinsSection.vue'
import PartPropertiesSection from '@/components/inspector/PartPropertiesSection.vue'
import { Switch } from '@/components/ui/switch'
import { Separator } from '@/components/ui/separator'
import { partManualPath } from '@/services/manual'
import { isWifiBoard } from '@/services/networkFormat'
import { createDuplicatePartPayload } from '@/services/partPlacement'
import { isBenchSupplyManifest, isLogicIcPartId } from '@cirku/sim-core'
import { getCatalogPart, getEffectiveManifestCatalog } from '@/services/partsCatalog'
import { formatRotationDeg, parseRotationDeg } from '@/services/propertyUnits'
import { formatCm, parseCmInput } from '@/services/units'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const props = defineProps<{
  part: PartInstance
}>()

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const catalogEntry = computed(() => getCatalogPart(props.part.partId))
const manualPath = computed(() => partManualPath(catalogEntry.value))

const liveSensorTelemetry = computed(() => simStore.getSensorTelemetry(props.part))
const hasSensorCurves = computed(() => sensorFieldsOf(props.part.partId).length > 0)

const manifest = computed(() => getEffectiveManifestCatalog().get(props.part.partId))
const trimmers = computed(() => trimmersOf(props.part.partId, manifest.value))
const hasOwnControls = computed(() => (manifest.value?.controls?.length ?? 0) > 0)

/** Bench power supply (3.11): Output section at the top; its settings leave the Properties list. */
const isBenchSupply = computed(() => isBenchSupplyManifest(manifest.value))
const BENCH_SUPPLY_KEYS = ['v_set', 'i_limit', 'output_on'] as const

/** RFID cards and readers: UID, Tap card and what the reader sees (RFID, Gas and IR UI v1). */
const isRfidCard = computed(() => RFID_CARD_PART_IDS.has(props.part.partId))
const isRfidPart = computed(() => isRfidCard.value || props.part.partId === RFID_READER_PART_ID)
const RFID_CARD_KEYS = ['uid'] as const

/** Settings that have their own section leave the Properties list. */
const sectionKeys = computed<readonly string[]>(() => [
  CONTROL_VALUES_PROPERTY,
  ...(isBenchSupply.value ? BENCH_SUPPLY_KEYS : []),
  ...(isRfidCard.value ? RFID_CARD_KEYS : []),
  ...trimmers.value.map((t) => t.property),
])

/** 74HC gate and shift-register chips (Phase 9): pinout drawing with live levels. */
const isLogicIc = computed(() => isLogicIcPartId(props.part.partId))
const isCameraPart = computed(() => useCameraStore().cameras.some((c) => c.id === props.part.id))

/** A mounted board moves with its host: its position and rotation are not edited here (ADR-091). */
const isMounted = computed(() => props.part.mount !== undefined)
const carriesMounted = computed(() =>
  projectStore.project.parts.some((p) => p.mount?.hostId === props.part.id),
)
// A ribbon-cabled board (the GPIO breakout) keeps its own position.
const positionLocked = computed(
  () => simStore.isEditingLocked || (isMounted.value && props.part.mount?.ribbon !== true),
)

/** Pumps, valves and flow sensors have a hose outlet (Water Simulation v1). */
const canDrawHose = computed(() => isHoseSourcePart(props.part.partId))
const drawingHoseHere = computed(() => {
  const from = editorStore.drawingHose?.from
  return from?.kind === 'part' && from.id === props.part.id
})

function toggleDrawHose() {
  if (drawingHoseHere.value) editorStore.stopDrawingHose()
  else editorStore.startDrawingHose({ kind: 'part', id: props.part.id })
}

/** The sensor holder of a tank points the part down; turning it upright here would undo that. */
const tilted = computed(() => {
  const [x, , z] = props.part.transform.rotation
  return Math.hypot(x, z) > 1e-3
})

const displayedTransform = computed(() =>
  editorStore.liveTransform?.partId === props.part.id
    ? editorStore.liveTransform.transform
    : props.part.transform,
)

const displayedPosition = computed(() => displayedTransform.value.position)
const displayedYawDeg = computed(() => quaternionToYawDeg(displayedTransform.value.rotation))

const nameDraft = ref(props.part.name)
const posDraft = ref<[string, string, string]>([
  formatCm(displayedPosition.value[0]),
  formatCm(displayedPosition.value[1]),
  formatCm(displayedPosition.value[2]),
])
const rotationDraft = ref(formatRotationDeg(displayedYawDeg.value))
const rotationInvalid = ref(false)

const duplicateNameWarning = computed(() => {
  const current = nameDraft.value.trim() || props.part.name.trim()
  if (!current) return null
  const normalized = current.toLowerCase()
  const hasOther = projectStore.project.parts.some(
    (other) => other.id !== props.part.id && other.name.trim().toLowerCase() === normalized,
  )
  return hasOther ? `Another part is called ${current}` : null
})

function syncPositionFrom(pos: readonly [number, number, number]) {
  posDraft.value = [formatCm(pos[0]), formatCm(pos[1]), formatCm(pos[2])]
}

watch(
  () => [props.part.id, props.part.name] as const,
  ([, nextName]) => {
    nameDraft.value = nextName
  },
)

watch(
  displayedPosition,
  (nextPos) => {
    syncPositionFrom(nextPos)
  },
  { deep: true },
)

watch(
  () => [props.part.id, displayedYawDeg.value] as const,
  ([, nextYaw]) => {
    rotationDraft.value = formatRotationDeg(nextYaw)
    rotationInvalid.value = false
  },
)

function commitName() {
  if (simStore.isEditingLocked) {
    nameDraft.value = props.part.name
    return
  }
  const trimmed = nameDraft.value.trim()
  if (!trimmed) {
    nameDraft.value = props.part.name
    return
  }
  nameDraft.value = trimmed
  if (trimmed !== props.part.name) {
    projectStore.run('rename_part', { id: props.part.id, name: trimmed })
  }
}

function revertName(event: KeyboardEvent) {
  nameDraft.value = props.part.name
  ;(event.target as HTMLInputElement | null)?.blur()
}

function commitAxis(axis: 0 | 1 | 2) {
  if (positionLocked.value) {
    posDraft.value[axis] = formatCm(props.part.transform.position[axis])
    return
  }
  const raw = posDraft.value[axis]
  const parsedMetres = parseCmInput(raw)
  if (parsedMetres === null) {
    posDraft.value[axis] = formatCm(props.part.transform.position[axis])
    return
  }
  const valueMetres = axis === 1 ? clampAboveFloor(parsedMetres) : parsedMetres
  const current = props.part.transform.position
  if (Math.abs(valueMetres - current[axis]) < 1e-6) {
    posDraft.value[axis] = formatCm(current[axis])
    return
  }
  const nextPosition: [number, number, number] = [current[0], current[1], current[2]]
  nextPosition[axis] = valueMetres
  projectStore.run('move_part', {
    id: props.part.id,
    transform: {
      ...props.part.transform,
      position: nextPosition,
    },
  })
}

function revertAxis(axis: 0 | 1 | 2, event: KeyboardEvent) {
  posDraft.value[axis] = formatCm(props.part.transform.position[axis])
  ;(event.target as HTMLInputElement | null)?.blur()
}

function onRotationInput(value: string) {
  rotationDraft.value = value
  if (rotationInvalid.value) rotationInvalid.value = false
}

function commitRotation() {
  if (positionLocked.value || tilted.value) {
    rotationDraft.value = formatRotationDeg(quaternionToYawDeg(props.part.transform.rotation))
    return
  }
  const parsedDeg = parseRotationDeg(rotationDraft.value)
  if (parsedDeg === null) {
    rotationInvalid.value = true
    return
  }
  rotationInvalid.value = false
  const normalizedTarget = ((parsedDeg % 360) + 360) % 360
  const currentYaw = quaternionToYawDeg(props.part.transform.rotation)
  rotationDraft.value = formatRotationDeg(normalizedTarget)

  const diff = Math.abs(normalizedTarget - currentYaw)
  if (Math.min(diff, 360 - diff) < 1e-3) return

  projectStore.run('move_part', {
    id: props.part.id,
    transform: {
      ...props.part.transform,
      rotation: yawDegToQuaternion(normalizedTarget),
    },
  })
}

function revertRotation(event: KeyboardEvent) {
  rotationDraft.value = formatRotationDeg(quaternionToYawDeg(props.part.transform.rotation))
  rotationInvalid.value = false
  ;(event.target as HTMLInputElement | null)?.blur()
}

function duplicateCurrentPart() {
  if (simStore.isEditingLocked) return
  const payload = createDuplicatePartPayload({
    source: props.part,
    existingParts: projectStore.project.parts,
  })
  projectStore.run('duplicate_part', payload)
  editorStore.selectPart(payload.newId)
}

function deleteCurrentPart() {
  if (simStore.isEditingLocked) return
  const id = props.part.id
  projectStore.run('remove_part', { id })
  editorStore.selectPart(null)
}

/** The library part whose live controls it has: a copy keeps the original's (Custom Controls v1, D). */
const controlPartId = computed(() => controlSourcePartId(props.part.partId, manifest.value))

const isButtonPart = computed(
  () => controlPartId.value === 'button_6x6' || controlPartId.value === 'button_12x12',
)

const isPotPart = computed(
  () => controlPartId.value === 'pot_rotary_10k' || controlPartId.value === 'pot_trimmer_10k',
)

const isSwitchPart = computed(
  () => controlPartId.value === 'switch_toggle' || controlPartId.value === 'switch_slide',
)

const isDipSwitchPart = computed(() => controlPartId.value === 'dip_switch_4')

const isTouchPart = computed(() => controlPartId.value === 'touch_ttp223')

const isIrObstaclePart = computed(() => controlPartId.value === 'ir_obstacle')

const isKeypadPart = computed(() => controlPartId.value === 'keypad_4x4')

const isIrRemotePart = computed(() => controlPartId.value === 'ir_remote_21')

const isButtonPressed = computed(() => simStore.pressedButtonIds.has(props.part.id))
const potRatioPct = computed(() => Math.round(simStore.getPotRatio(props.part.id) * 100))
const switchPosition = computed(() => simStore.getSwitchPosition(props.part.id))
const dipState = computed(() => simStore.getDipState(props.part.id))
const isTouchActive = computed(() => simStore.touchedPartIds.has(props.part.id))
const touchMode = computed(() => {
  const mode = props.part.properties.mode ?? catalogEntry.value?.properties.mode
  return mode === 'toggle' ? 'toggle' : 'momentary'
})
const pressedKeypadKeys = computed(() => new Set(simStore.getPressedKeypadKeys(props.part.id)))
const pressedIrKey = computed(() => simStore.pressedIrKeyByPartId[props.part.id] ?? null)

const KEYPAD_ROWS: readonly (readonly string[])[] = [
  ['1', '2', '3', 'A'],
  ['4', '5', '6', 'B'],
  ['7', '8', '9', 'C'],
  ['*', '0', '#', 'D'],
]

const IR_REMOTE_ROWS: readonly (readonly string[])[] = [
  ['CH-', 'CH', 'CH+'],
  ['|<<', '>>|', '>||'],
  ['-', '+', 'EQ'],
  ['0', '100+', '200+'],
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
]

function onTouchPointerDown() {
  if (touchMode.value === 'toggle') {
    void simStore.toggleTouchActive(props.part.id)
  } else {
    void simStore.setTouchActive(props.part.id, true)
  }
}

function onTouchPointerUp() {
  if (touchMode.value === 'momentary') {
    void simStore.setTouchActive(props.part.id, false)
  }
}

function onIrKeyDown(key: string) {
  const address =
    typeof props.part.properties.address === 'number'
      ? props.part.properties.address
      : typeof catalogEntry.value?.properties.address === 'number'
        ? catalogEntry.value.properties.address
        : 0
  const keys = catalogEntry.value?.properties.keys as Record<string, number> | undefined
  void simStore.triggerIrRemoteKey(props.part.id, key, address, keys?.[key])
}

function onIrKeyUp() {
  void simStore.triggerIrRemoteKey(props.part.id, null)
}

const hasLiveInputControl = computed(
  () =>
    isSwitchPart.value ||
    isDipSwitchPart.value ||
    (simStore.isLive &&
      (isButtonPart.value ||
        isPotPart.value ||
        isTouchPart.value ||
        isIrObstaclePart.value ||
        isKeypadPart.value ||
        isIrRemotePart.value)),
)

function onPotSliderInput(event: Event) {
  const pct = Number((event.target as HTMLInputElement).value)
  if (Number.isFinite(pct)) {
    void simStore.setPotRatio(props.part.id, pct / 100)
  }
}

const axes: { index: 0 | 1 | 2; label: string }[] = [
  { index: 0, label: 'X' },
  { index: 1, label: 'Y' },
  { index: 2, label: 'Z' },
]
</script>

<template>
  <div class="space-y-4 p-3.5">
    <!-- 1. Header: thumbnail, editable name, part type, optional duplicate-name note -->
    <div class="space-y-1.5">
      <div class="flex items-start gap-2.5">
        <div
          class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-cirku-subtle p-1"
        >
          <img
            v-if="catalogEntry?.thumbnailUrl"
            :src="catalogEntry.thumbnailUrl"
            :alt="catalogEntry.name"
            draggable="false"
            class="max-h-full max-w-full object-contain"
          />
          <span v-else class="font-mono text-[10px] text-cirku-muted">{{ part.partId }}</span>
        </div>

        <div class="min-w-0 flex-1 space-y-0.5">
          <div class="flex items-center gap-1.5">
            <input
              v-model="nameDraft"
              type="text"
              maxlength="100"
              :disabled="simStore.isEditingLocked"
              aria-label="Part name"
              class="h-7 min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1.5 -ml-1.5 text-[14px] font-semibold text-cirku-text transition-colors hover:border-cirku-border focus:border-brand focus:bg-cirku-panel focus:outline-none focus:ring-2 focus:ring-brand/15 disabled:cursor-not-allowed disabled:opacity-65"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
              @keydown.esc.prevent="revertName"
              @blur="commitName"
            />
            <span
              v-if="simStore.isLive"
              class="shrink-0 rounded-full bg-status-run-subtle px-2 py-0.5 text-[10px] font-semibold text-status-run"
            >
              Live
            </span>
          </div>
          <div class="flex items-center gap-2">
            <p class="min-w-0 flex-1 truncate text-[11px] text-cirku-muted">
              {{ catalogEntry?.displayName ?? part.partId }}
            </p>
            <ManualLink v-if="manualPath" :path="manualPath" :about="catalogEntry?.displayName" />
          </div>
        </div>
      </div>

      <p
        v-if="duplicateNameWarning"
        role="status"
        class="flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1 text-[11px] font-medium text-status-warn"
      >
        <AlertTriangle class="size-3.5 shrink-0" aria-hidden="true" />
        <span class="truncate">{{ duplicateNameWarning }}</span>
      </p>
    </div>

    <Separator class="bg-cirku-border" />

    <!-- Bench power supply Output section (Bench Power Supply v1) -->
    <template v-if="isBenchSupply">
      <BenchSupplyOutputSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- Live Sensor Readings & "Environment here" while running/paused (World and Custom Parts v1 A) -->
    <template v-if="liveSensorTelemetry">
      <section class="space-y-2.5" aria-label="Live sensor readings">
        <div class="flex items-center justify-between">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
            Live readings
          </h3>
          <span class="text-[10px] font-medium text-status-run">
            {{ simStore.isRunning ? 'Running' : 'Paused' }}
          </span>
        </div>

        <div
          :class="[
            'grid gap-2',
            liveSensorTelemetry.tiles.length > 1 ? 'grid-cols-2' : 'grid-cols-1',
          ]"
        >
          <LiveReadingTile
            v-for="tile in liveSensorTelemetry.tiles"
            :key="tile.label"
            :label="tile.label"
            :value="tile.value"
            :unit="tile.unit"
            :accent="tile.accent === 'active' ? 'active' : 'normal'"
          />
        </div>

        <div class="space-y-1.5 rounded-lg border border-cirku-border bg-cirku-subtle/40 p-2.5">
          <div class="flex items-center justify-between text-[10.5px]">
            <span class="font-semibold uppercase tracking-wider text-cirku-muted">
              Environment here
            </span>
            <span class="font-medium text-brand">
              {{ liveSensorTelemetry.environmentHere.zoneName }}
            </span>
          </div>
          <div class="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-[11px] text-cirku-text">
            <span>{{ liveSensorTelemetry.environmentHere.temperatureC.toFixed(1) }} °C</span>
            <span>{{ Math.round(liveSensorTelemetry.environmentHere.humidityPct) }} % RH</span>
            <span>{{ Math.round(liveSensorTelemetry.environmentHere.lightLux) }} lux</span>
            <span
              >{{ Math.round(liveSensorTelemetry.environmentHere.soilMoisturePct) }} % soil</span
            >
          </div>
        </div>
      </section>

      <Separator class="bg-cirku-border" />
    </template>

    <!-- Sensor sliders and curves (Real Network UI v1 E, Phase 8 step 8.4) -->
    <template v-if="hasSensorCurves">
      <SensorCurveSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- Live interactive controls -->
    <template v-if="hasLiveInputControl">
      <section class="space-y-2">
        <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
          {{ simStore.isLive ? 'Live Control' : 'Switch Position' }}
        </h3>

        <button
          v-if="isButtonPart"
          type="button"
          :aria-pressed="isButtonPressed"
          :class="[
            'inline-flex h-8 w-full items-center justify-center rounded-md border text-xs font-medium transition-colors select-none',
            isButtonPressed
              ? 'border-brand bg-brand text-white'
              : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
          ]"
          @pointerdown.prevent="void simStore.setButtonPressed(part.id, true)"
          @pointerup="void simStore.setButtonPressed(part.id, false)"
          @pointerleave="isButtonPressed && void simStore.setButtonPressed(part.id, false)"
          @pointercancel="void simStore.setButtonPressed(part.id, false)"
        >
          {{ isButtonPressed ? 'Pressed (release)' : 'Hold to press' }}
        </button>

        <div v-else-if="isPotPart" class="space-y-1.5">
          <div class="flex items-center justify-between text-xs">
            <span class="text-cirku-muted">Wiper</span>
            <span class="font-mono font-medium text-cirku-text">{{ potRatioPct }} %</span>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            :value="potRatioPct"
            aria-label="Potentiometer wiper position"
            class="h-1.5 w-full cursor-pointer accent-brand"
            @input="onPotSliderInput"
          />
        </div>

        <button
          v-else-if="isSwitchPart"
          type="button"
          :aria-pressed="switchPosition === 1"
          :class="[
            'inline-flex h-8 w-full items-center justify-between rounded-md border px-2.5 text-xs font-medium transition-colors select-none',
            switchPosition === 1
              ? 'border-brand bg-brand text-white'
              : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
          ]"
          @click="void simStore.toggleSwitchPosition(part.id)"
        >
          <span>{{ switchPosition === 0 ? 'Position A' : 'Position B' }}</span>
          <span class="font-mono text-[11px] opacity-90">
            {{ switchPosition === 0 ? 'COM ↔ A' : 'COM ↔ B' }}
          </span>
        </button>

        <div v-else-if="isDipSwitchPart" class="grid grid-cols-4 gap-1.5">
          <button
            v-for="(on, idx) in dipState"
            :key="idx"
            type="button"
            :aria-pressed="on"
            :class="[
              'flex flex-col items-center justify-center rounded-md border py-1.5 text-[11px] font-medium transition-colors select-none',
              on
                ? 'border-brand bg-brand text-white'
                : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
            ]"
            @click="void simStore.toggleDipSwitch(part.id, idx)"
          >
            <span class="font-mono text-[10px]">SW{{ idx + 1 }}</span>
            <span class="text-[9px] font-semibold uppercase">{{ on ? 'ON' : 'OFF' }}</span>
          </button>
        </div>

        <button
          v-else-if="isTouchPart"
          type="button"
          :aria-pressed="isTouchActive"
          :class="[
            'inline-flex h-8 w-full items-center justify-center rounded-md border text-xs font-medium transition-colors select-none',
            isTouchActive
              ? 'border-brand bg-brand text-white'
              : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
          ]"
          @pointerdown.prevent="onTouchPointerDown"
          @pointerup="onTouchPointerUp"
          @pointerleave="touchMode === 'momentary' && isTouchActive && onTouchPointerUp()"
          @pointercancel="onTouchPointerUp"
        >
          {{
            touchMode === 'toggle'
              ? isTouchActive
                ? 'Active (tap to turn off)'
                : 'Tap to toggle'
              : isTouchActive
                ? 'Touched (release)'
                : 'Hold to touch'
          }}
        </button>

        <div
          v-else-if="isIrObstaclePart"
          class="flex items-center justify-between text-xs text-cirku-text"
        >
          <span>Object in front</span>
          <Switch
            :model-value="isTouchActive"
            aria-label="Object in front"
            @update:model-value="void simStore.setTouchActive(part.id, Boolean($event))"
          />
        </div>

        <div v-else-if="isKeypadPart" class="grid grid-cols-4 gap-1">
          <template v-for="(row, rIdx) in KEYPAD_ROWS" :key="rIdx">
            <button
              v-for="key in row"
              :key="key"
              type="button"
              :aria-pressed="pressedKeypadKeys.has(key)"
              :class="[
                'flex h-7 items-center justify-center rounded border font-mono text-xs font-semibold transition-colors select-none',
                pressedKeypadKeys.has(key)
                  ? 'border-brand bg-brand text-white'
                  : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
              ]"
              @pointerdown.prevent="void simStore.setKeypadKeyPressed(part.id, key, true)"
              @pointerup="void simStore.setKeypadKeyPressed(part.id, key, false)"
              @pointerleave="
                pressedKeypadKeys.has(key) && void simStore.setKeypadKeyPressed(part.id, key, false)
              "
              @pointercancel="void simStore.setKeypadKeyPressed(part.id, key, false)"
            >
              {{ key }}
            </button>
          </template>
        </div>

        <div v-else-if="isIrRemotePart" class="grid grid-cols-3 gap-1">
          <template v-for="(row, rIdx) in IR_REMOTE_ROWS" :key="rIdx">
            <button
              v-for="key in row"
              :key="key"
              type="button"
              :aria-pressed="pressedIrKey === key"
              :class="[
                'flex h-6 items-center justify-center rounded border font-mono text-[10px] font-semibold transition-colors select-none',
                pressedIrKey === key
                  ? 'border-brand bg-brand text-white'
                  : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
              ]"
              @pointerdown.prevent="onIrKeyDown(key)"
              @pointerup="onIrKeyUp"
              @pointerleave="pressedIrKey === key && onIrKeyUp()"
              @pointercancel="onIrKeyUp"
            >
              {{ key }}
            </button>
          </template>
        </div>
      </section>

      <Separator class="bg-cirku-border" />
    </template>

    <!-- Controls of a user-built part (Custom Controls v1, B) -->
    <template v-if="hasOwnControls">
      <CustomControlsSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- Onboard potentiometers (Custom Controls v1, G) -->
    <template v-if="trimmers.length > 0">
      <TrimmersSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- RFID cards and readers (RFID, Gas and IR UI v1) -->
    <template v-if="isRfidPart">
      <RfidSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- Wi-Fi boards: Network block (Network and Dashboard v1, section B) -->
    <template v-if="isWifiBoard(part.partId)">
      <NetworkInspectorSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- Logic chips: pinout drawing, live level dots, gate table (Phase 9 UI v1, section A) -->
    <template v-if="isLogicIc">
      <LogicIcSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- Camera parts: picture source, file, webcam fallback (Phase 9 UI v1, section C) -->
    <template v-if="isCameraPart">
      <CameraSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- Mounted expansion boards: stack, pins used, Unmount (Phase 9 UI v1, section B) -->
    <template v-if="isMounted || carriesMounted">
      <MountSection :part="part" />
      <Separator class="bg-cirku-border" />
    </template>

    <!-- Water hose of a pump, valve or flow sensor (Water Simulation v1, section B) -->
    <template v-if="canDrawHose && !simStore.isEditingLocked">
      <button
        type="button"
        :aria-pressed="drawingHoseHere"
        :class="[
          'inline-flex h-8 w-full items-center justify-center rounded-md border text-xs font-medium transition-colors',
          drawingHoseHere
            ? 'border-brand bg-brand text-white'
            : 'border-cirku-border bg-cirku-panel text-cirku-text hover:bg-cirku-subtle',
        ]"
        @click="toggleDrawHose"
      >
        {{ drawingHoseHere ? 'Cancel hose' : 'Draw hose' }}
      </button>
      <Separator class="bg-cirku-border" />
    </template>

    <!-- 2. Position (X / Y / Z in cm) & Rotation (vertical axis in degrees) -->
    <section class="space-y-2.5">
      <div class="space-y-2">
        <div class="flex items-center justify-between">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
            Position
          </h3>
          <span class="font-mono text-[10px] text-cirku-muted">cm</span>
        </div>

        <div class="grid grid-cols-3 gap-1.5">
          <label
            v-for="axis in axes"
            :key="axis.label"
            class="flex items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2 py-1.5 transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15"
          >
            <span class="text-[11px] font-medium text-cirku-muted">{{ axis.label }}</span>
            <input
              v-model="posDraft[axis.index]"
              type="text"
              inputmode="decimal"
              :disabled="positionLocked"
              :title="isMounted ? 'Mounted: move the board it sits on, or Unmount it' : undefined"
              :aria-label="`Position ${axis.label} (cm)`"
              class="w-full min-w-0 bg-transparent font-mono text-xs text-cirku-text focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
              @keydown.esc.prevent="revertAxis(axis.index, $event)"
              @blur="commitAxis(axis.index)"
            />
          </label>
        </div>
      </div>

      <div class="flex items-center justify-between gap-2">
        <span class="text-xs text-cirku-text">Rotation</span>
        <input
          type="text"
          inputmode="decimal"
          :value="rotationDraft"
          :disabled="positionLocked || tilted"
          :title="isMounted ? 'Mounted: turn the board it sits on, or Unmount it' : undefined"
          aria-label="Rotation (degrees)"
          :aria-invalid="rotationInvalid"
          :class="[
            'h-7 w-[112px] shrink-0 rounded-md border bg-cirku-panel px-2 text-right font-mono text-xs transition-colors outline-none disabled:cursor-not-allowed disabled:opacity-60',
            rotationInvalid
              ? 'border-status-error bg-red-50/70 text-status-error focus:border-status-error focus:ring-2 focus:ring-status-error/20'
              : 'border-cirku-border text-cirku-text focus:border-brand focus:ring-2 focus:ring-brand/15',
          ]"
          @input="onRotationInput(($event.target as HTMLInputElement).value)"
          @keydown.enter="commitRotation"
          @keydown.esc.prevent="revertRotation"
          @blur="commitRotation"
        />
      </div>
    </section>

    <Separator class="bg-cirku-border" />

    <!-- 3. Properties (editable controls + read-only hardware facts) -->
    <PartPropertiesSection
      :part="part"
      :manifest-properties="catalogEntry?.properties ?? {}"
      :pin-count="catalogEntry?.pinCount ?? 0"
      :fidelity="catalogEntry?.fidelity ?? 'unknown'"
      :exclude-keys="sectionKeys"
    />

    <Separator class="bg-cirku-border" />

    <!-- 4. Pins (type dot, pin name, custom label, 3D hover highlight) -->
    <PartPinsSection :part="part" :pins="catalogEntry?.pins ?? []" />

    <Separator class="bg-cirku-border" />

    <!-- 5. Bottom actions: Duplicate (Ctrl+D) & Delete (red) -->
    <div class="grid grid-cols-2 gap-2 pt-0.5">
      <button
        type="button"
        :disabled="simStore.isEditingLocked"
        :title="
          simStore.isEditingLocked ? 'Stop the simulation to edit' : 'Duplicate part (Ctrl+D)'
        "
        class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle focus:outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-45"
        @click="duplicateCurrentPart"
      >
        <Copy class="size-3.5 text-cirku-muted" aria-hidden="true" />
        <span>Duplicate</span>
      </button>

      <button
        type="button"
        :disabled="simStore.isEditingLocked"
        :title="simStore.isEditingLocked ? 'Stop the simulation to edit' : 'Delete part (Delete)'"
        class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50/70 px-2.5 text-xs font-medium text-status-error transition-colors hover:border-red-300 hover:bg-red-100/80 focus:outline-none focus-visible:border-status-error focus-visible:ring-2 focus-visible:ring-status-error/20 disabled:cursor-not-allowed disabled:opacity-45"
        @click="deleteCurrentPart"
      >
        <Trash2 class="size-3.5" aria-hidden="true" />
        <span>Delete</span>
      </button>
    </div>
  </div>
</template>
