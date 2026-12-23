<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Trash2 } from '@lucide/vue'
import type { Wire, WireBendCorner, WireEndType, WireStyle } from '@cirku/project-format'
import { getWireJointKind, type WireJointKind } from '@cirku/parts/wire-joints'
import { defaultWireEndType } from '@cirku/scene'
import { Separator } from '@/components/ui/separator'
import {
  buildProjectNetsSummary,
  formatPinEndpointLabel,
  WIRE_COLOR_SWATCHES,
} from '@/services/wireService'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{
  wire: Wire
  locked?: boolean
}>()

const projectStore = useProjectStore()
const editorStore = useEditorStore()

const fromPart = computed(() =>
  projectStore.project.parts.find((p) => p.id === props.wire.from.partInstanceId),
)
const toPart = computed(() =>
  projectStore.project.parts.find((p) => p.id === props.wire.to.partInstanceId),
)

const subtitle = computed(() => {
  const a = formatPinEndpointLabel(fromPart.value, props.wire.from.pinId)
  const b = formatPinEndpointLabel(toPart.value, props.wire.to.pinId)
  return `${a} → ${b}`
})

const currentStyle = computed<WireStyle>(() => props.wire.style ?? 'curved')

const defaultNetName = computed(() => {
  const nets = buildProjectNetsSummary(projectStore.project)
  const net = nets.find((n) => n.wireIds.includes(props.wire.id))
  return net?.name ?? props.wire.from.pinId
})

const netNameDraft = ref(props.wire.netName ?? defaultNetName.value)

watch(
  () => [props.wire.id, props.wire.netName, defaultNetName.value] as const,
  ([, explicit, fallback]) => {
    netNameDraft.value = explicit ?? fallback
  },
)

const autoEndA = computed<WireEndType>(() =>
  defaultWireEndType(fromPart.value?.partId ?? '', props.wire.from.pinId),
)
const autoEndB = computed<WireEndType>(() =>
  defaultWireEndType(toPart.value?.partId ?? '', props.wire.to.pinId),
)
const endA = computed<WireEndType>(() => props.wire.endA ?? autoEndA.value)
const endB = computed<WireEndType>(() => props.wire.endB ?? autoEndB.value)
/** Loose leads and screw terminals choose their own look, so there is nothing to switch there. */
const JOINT_LABELS: Readonly<Record<WireJointKind, string>> = {
  lead: 'Heat-shrink sleeve',
  screw: 'Bare wire tip',
}
const jointA = computed(() => getWireJointKind(fromPart.value?.partId ?? '', props.wire.from.pinId))
const jointB = computed(() => getWireJointKind(toPart.value?.partId ?? '', props.wire.to.pinId))
const endOptions: readonly { value: WireEndType; label: string }[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
]

/** Choosing the automatic type again clears the override (back to the default). */
function setEnd(which: 'endA' | 'endB', value: WireEndType) {
  if (props.locked) return
  const current = which === 'endA' ? endA.value : endB.value
  if (current === value) return
  const auto = which === 'endA' ? autoEndA.value : autoEndB.value
  projectStore.run('update_wire', { id: props.wire.id, [which]: value === auto ? null : value })
}

const styleOptions: readonly { value: WireStyle; label: string }[] = [
  { value: 'curved', label: 'Curved' },
  { value: 'straight', label: 'Straight' },
  { value: 'bent', label: 'Bent' },
]

const currentCorner = computed<WireBendCorner>(() => props.wire.bendCorner ?? 'auto')

/** Which way a Bent wire turns at each corner, as seen from the Top view (Wire Hop-overs v1). */
const cornerOptions: readonly { value: WireBendCorner; label: string; title: string }[] = [
  { value: 'auto', label: 'Auto', title: 'Turn the way that crosses the fewest other wires' },
  { value: 'x', label: 'Across first', title: 'Go left or right first (Top view), then turn' },
  { value: 'z', label: 'Along first', title: 'Go up or down first (Top view), then turn' },
]

function setCorner(corner: WireBendCorner) {
  if (props.locked) return
  if (currentCorner.value === corner) return
  projectStore.run('update_wire', {
    id: props.wire.id,
    bendCorner: corner === 'auto' ? null : corner,
  })
}

function setColor(hex: string) {
  if (props.locked) return
  if (props.wire.color.toLowerCase() === hex.toLowerCase()) return
  projectStore.run('update_wire', { id: props.wire.id, color: hex })
}

function setStyle(style: WireStyle) {
  if (props.locked) return
  if (currentStyle.value === style) return
  projectStore.run('update_wire', { id: props.wire.id, style })
}

function commitNetName() {
  if (props.locked) return
  const trimmed = netNameDraft.value.trim()
  const current = props.wire.netName ?? ''
  if (!trimmed || trimmed === defaultNetName.value) {
    if (current) {
      projectStore.run('update_wire', { id: props.wire.id, netName: null })
    }
    netNameDraft.value = defaultNetName.value
    return
  }
  if (trimmed !== current) {
    projectStore.run('update_wire', { id: props.wire.id, netName: trimmed })
  }
}

function revertNetName(event: KeyboardEvent) {
  netNameDraft.value = props.wire.netName ?? defaultNetName.value
  ;(event.target as HTMLInputElement | null)?.blur()
}

function deleteWire() {
  if (props.locked) return
  const id = props.wire.id
  projectStore.run('remove_wire', { id })
  editorStore.selectWire(null)
}
</script>

<template>
  <div class="space-y-4 p-3.5">
    <!-- Header -->
    <div class="space-y-0.5">
      <h3 class="text-[14px] font-semibold text-cirku-text">Wire</h3>
      <p class="truncate text-[11px] text-cirku-muted" :title="subtitle">{{ subtitle }}</p>
    </div>

    <Separator class="bg-cirku-border" />

    <!-- Colour swatches -->
    <section class="space-y-2">
      <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Colour</h4>
      <div class="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Wire colour">
        <button
          v-for="swatch in WIRE_COLOR_SWATCHES"
          :key="swatch.id"
          type="button"
          role="radio"
          :aria-label="swatch.label"
          :aria-checked="wire.color.toLowerCase() === swatch.hex.toLowerCase()"
          :disabled="locked"
          :title="swatch.label"
          :style="{ backgroundColor: swatch.hex }"
          :class="[
            'size-6 rounded-full border transition-transform disabled:cursor-not-allowed disabled:opacity-50',
            wire.color.toLowerCase() === swatch.hex.toLowerCase()
              ? 'scale-110 border-brand ring-2 ring-brand/30'
              : 'border-cirku-border-strong hover:scale-105',
          ]"
          @click="setColor(swatch.hex)"
        />
      </div>
    </section>

    <!-- Style -->
    <section class="space-y-2">
      <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Style</h4>
      <div
        class="grid grid-cols-3 gap-1 rounded-lg bg-cirku-subtle p-0.5"
        role="radiogroup"
        aria-label="Wire style"
      >
        <button
          v-for="opt in styleOptions"
          :key="opt.value"
          type="button"
          role="radio"
          :aria-checked="currentStyle === opt.value"
          :disabled="locked"
          :class="[
            'h-7 rounded-md text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
            currentStyle === opt.value
              ? 'bg-cirku-panel text-cirku-text shadow-xs'
              : 'text-cirku-muted hover:text-cirku-text',
          ]"
          @click="setStyle(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>
    </section>

    <!-- Bent wire corner (Wire Hop-overs v1) -->
    <section v-if="currentStyle === 'bent'" class="space-y-2" data-testid="wire-corner">
      <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Corner</h4>
      <div
        class="grid grid-cols-3 gap-1 rounded-lg bg-cirku-subtle p-0.5"
        role="radiogroup"
        aria-label="Bent wire corner"
      >
        <button
          v-for="opt in cornerOptions"
          :key="opt.value"
          type="button"
          role="radio"
          :aria-checked="currentCorner === opt.value"
          :disabled="locked"
          :title="opt.title"
          :class="[
            'h-7 rounded-md text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
            currentCorner === opt.value
              ? 'bg-cirku-panel text-cirku-text shadow-xs'
              : 'text-cirku-muted hover:text-cirku-text',
          ]"
          @click="setCorner(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>
    </section>
    <p v-if="currentStyle !== 'straight'" class="text-[11px] text-cirku-muted">
      Double-click the wire to add a bend. Drag a round handle to move it. Click a handle and press
      Delete (or right-click it) to remove it.
    </p>

    <!-- Jumper ends -->
    <section v-if="currentStyle === 'curved'" class="space-y-2" data-testid="wire-ends">
      <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Ends</h4>
      <div
        v-for="end in [
          { key: 'endA' as const, label: 'End A', current: endA, joint: jointA },
          { key: 'endB' as const, label: 'End B', current: endB, joint: jointB },
        ]"
        :key="end.key"
        class="flex items-center justify-between gap-2"
      >
        <span class="text-xs text-cirku-text">{{ end.label }}</span>
        <span v-if="end.joint" class="text-xs text-cirku-muted">{{ JOINT_LABELS[end.joint] }}</span>
        <div
          v-else
          class="grid w-36 grid-cols-2 gap-1 rounded-lg bg-cirku-subtle p-0.5"
          role="radiogroup"
          :aria-label="`${end.label} type`"
        >
          <button
            v-for="opt in endOptions"
            :key="opt.value"
            type="button"
            role="radio"
            :aria-checked="end.current === opt.value"
            :disabled="locked"
            :class="[
              'h-7 rounded-md text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
              end.current === opt.value
                ? 'bg-cirku-panel text-cirku-text shadow-xs'
                : 'text-cirku-muted hover:text-cirku-text',
            ]"
            @click="setEnd(end.key, opt.value)"
          >
            {{ opt.label }}
          </button>
        </div>
      </div>
    </section>

    <!-- Net name -->
    <section class="space-y-1.5">
      <div class="flex items-center justify-between gap-2">
        <label for="wire-net-name" class="text-xs text-cirku-text">Net</label>
        <input
          id="wire-net-name"
          v-model="netNameDraft"
          type="text"
          maxlength="64"
          :disabled="locked"
          aria-label="Net name"
          class="h-7 w-36 rounded-md border border-cirku-border bg-cirku-panel px-2 font-mono text-xs text-cirku-text transition-colors outline-none focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:cursor-not-allowed disabled:bg-cirku-subtle disabled:opacity-60"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent="revertNetName"
          @blur="commitNetName"
        />
      </div>
    </section>

    <Separator class="bg-cirku-border" />

    <!-- Delete -->
    <button
      type="button"
      :disabled="locked"
      title="Delete wire (Delete)"
      class="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50/70 px-2.5 text-xs font-medium text-status-error transition-colors hover:border-red-300 hover:bg-red-100/80 disabled:cursor-not-allowed disabled:opacity-45"
      @click="deleteWire"
    >
      <Trash2 class="size-3.5" aria-hidden="true" />
      <span>Delete wire</span>
    </button>
  </div>
</template>
