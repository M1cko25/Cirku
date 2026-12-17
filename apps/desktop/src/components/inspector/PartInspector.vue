<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { AlertTriangle, Copy, Trash2 } from '@lucide/vue'
import type { PartInstance } from '@cirku/project-format'
import { clampAboveFloor, quaternionToYawDeg, yawDegToQuaternion } from '@cirku/scene'
import BenchSupplyOutputSection from '@/components/inspector/BenchSupplyOutputSection.vue'
import LiveReadingTile from '@/components/inspector/LiveReadingTile.vue'
import NetworkInspectorSection from '@/components/inspector/NetworkInspectorSection.vue'
import PartPinsSection from '@/components/inspector/PartPinsSection.vue'
import PartPropertiesSection from '@/components/inspector/PartPropertiesSection.vue'
import { Separator } from '@/components/ui/separator'
import { isWifiBoard } from '@/services/networkFormat'
import { createDuplicatePartPayload } from '@/services/partPlacement'
import { isBenchSupplyManifest } from '@cirku/sim-core'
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

const liveSensorTelemetry = computed(() => simStore.getSensorTelemetry(props.part))

/** Bench power supply (3.11): Output section at the top; its settings leave the Properties list. */
const isBenchSupply = computed(() =>
  isBenchSupplyManifest(getEffectiveManifestCatalog().get(props.part.partId)),
)
const BENCH_SUPPLY_KEYS = ['v_set', 'i_limit', 'output_on'] as const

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
  if (simStore.isEditingLocked) {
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
  if (simStore.isEditingLocked) {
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

const isButtonPart = computed(
  () => props.part.partId === 'button_6x6' || props.part.partId === 'button_12x12',
)

const isPotPart = computed(
  () => props.part.partId === 'pot_rotary_10k' || props.part.partId === 'pot_trimmer_10k',
)

const isButtonPressed = computed(() => simStore.pressedButtonIds.has(props.part.id))
const potRatioPct = computed(() => Math.round(simStore.getPotRatio(props.part.id) * 100))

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
          <p class="truncate text-[11px] text-cirku-muted">
            {{ catalogEntry?.displayName ?? part.partId }}
          </p>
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

    <!-- Live interactive controls while running (2.5) -->
    <template v-if="simStore.isLive && (isButtonPart || isPotPart)">
      <section class="space-y-2">
        <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
          Live Control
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
      </section>

      <Separator class="bg-cirku-border" />
    </template>

    <!-- Wi-Fi boards: Network block (Network and Dashboard v1, section B) -->
    <template v-if="isWifiBoard(part.partId)">
      <NetworkInspectorSection :part="part" />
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
              :disabled="simStore.isEditingLocked"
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
          :disabled="simStore.isEditingLocked"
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
      :exclude-keys="isBenchSupply ? BENCH_SUPPLY_KEYS : undefined"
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
