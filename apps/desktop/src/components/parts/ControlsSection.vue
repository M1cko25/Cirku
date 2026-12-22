<script setup lang="ts">
import { computed } from 'vue'
import { ArrowDown, ArrowUp, Copy, Crosshair, Plus, Trash2, X } from '@lucide/vue'
import { partCatalog } from '@cirku/parts'
import {
  controlHasSpot,
  controlSourcePartId,
  LIVE_CONTROL_PART_IDS,
  PART_CONTROL_LIMITS,
  type PartControl,
  type PartControlKind,
  type PartControlOf,
} from '@cirku/parts/sdk'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MAX_CONTROLS, parseObjectValue } from '@/services/partBuilderService'
import { usePartBuilderStore } from '@/stores/partBuilder'

/** Part builder: what people press, slide, type or tap on this part (Custom Controls v1, A). */

const builder = usePartBuilderStore()
const d = computed(() => builder.draft!)

const KINDS: { kind: PartControlKind; label: string }[] = [
  { kind: 'button', label: 'Button' },
  { kind: 'switch', label: 'Switch' },
  { kind: 'slider', label: 'Slider or potentiometer' },
  { kind: 'number', label: 'Number' },
  { kind: 'text', label: 'Text' },
  { kind: 'tap', label: 'Tap an object' },
]
const KIND_LABEL: Readonly<Record<PartControlKind, string>> = {
  button: 'Button',
  switch: 'Switch',
  slider: 'Slider',
  number: 'Number',
  text: 'Text',
  tap: 'Tap an object',
}

const inputCls =
  'h-7 w-full min-w-0 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15'
const labelCls = 'text-[10.5px] font-medium text-cirku-muted'
const smallBtnCls =
  'inline-flex h-7 items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2 text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle disabled:opacity-50'
const iconBtnCls = 'p-1 text-cirku-muted hover:text-cirku-text disabled:opacity-30'

const pinIds = computed(() => d.value.pins.map((p) => p.id))

/** The built-in part whose own controls this copy keeps. */
const copyOf = computed(() => {
  const b = d.value.behaviour
  const id = controlSourcePartId(
    'custom_draft',
    b.kind === 'based_on' ? { behaviour: `based_on:${b.partId}` } : null,
  )
  return LIVE_CONTROL_PART_IDS.includes(id) ? (partCatalog.get(id)?.name ?? id) : null
})

function val(ev: Event): string {
  return (ev.target as HTMLInputElement | HTMLSelectElement).value
}

function set(i: number, patch: Record<string, unknown>) {
  builder.updateControl(i, { ...d.value.controls[i]!, ...patch } as PartControl)
}

function setNum(i: number, key: string, ev: Event) {
  const input = ev.target as HTMLInputElement
  const v = Number(input.value)
  if (input.value.trim() === '' || !Number.isFinite(v)) {
    input.value = String((d.value.controls[i] as unknown as Record<string, unknown>)[key] ?? '')
    return
  }
  set(i, { [key]: v })
}

function setId(i: number, ev: Event) {
  const input = ev.target as HTMLInputElement
  const next = input.value.trim()
  if (next) set(i, { id: next })
  else input.value = d.value.controls[i]!.id
}

function setLabel(i: number, ev: Event) {
  const input = ev.target as HTMLInputElement
  const next = input.value.trim()
  if (next) set(i, { label: next })
  else input.value = d.value.controls[i]!.label
}

function setAction(i: number, c: PartControl, kind: string) {
  const [first = '', second = first] = pinIds.value
  if (kind === 'connect_pins') set(i, { action: { kind, pins: [first, second] } })
  else if (kind === 'set_voltage') {
    const analog = d.value.pins.find((p) => p.type === 'analog')?.id ?? first
    set(i, { action: { kind, pin: analog, atMin: 0, atMax: 5 } })
  } else set(i, { action: { kind: 'script' } })
}

function setJoinedPin(i: number, c: PartControlOf<'button' | 'switch'>, side: 0 | 1, pin: string) {
  if (c.action.kind !== 'connect_pins') return
  const pins: [string, string] = [...c.action.pins]
  pins[side] = pin
  set(i, { action: { ...c.action, pins } })
}

function setVoltage(
  i: number,
  c: PartControlOf<'slider'>,
  patch: { pin?: string; atMin?: number; atMax?: number },
) {
  if (c.action.kind === 'set_voltage') set(i, { action: { ...c.action, ...patch } })
}

function setVolts(i: number, c: PartControlOf<'slider'>, key: 'atMin' | 'atMax', ev: Event) {
  const v = Number(val(ev))
  if (Number.isFinite(v)) {
    setVoltage(i, c, { [key]: Math.min(PART_CONTROL_LIMITS.maxVoltage, Math.max(0, v)) })
  }
}

function setObject(
  i: number,
  c: PartControlOf<'tap'>,
  at: number,
  patch: { name?: string; value?: number | string },
) {
  set(i, { objects: c.objects.map((o, n) => (n === at ? { ...o, ...patch } : o)) })
}

function addObject(i: number, c: PartControlOf<'tap'>) {
  const n = c.objects.length + 1
  set(i, { objects: [...c.objects, { name: `Object ${n}`, value: n }] })
}

/** Pins a control uses that the part no longer has still show, so the picker tells the truth. */
function pinChoices(current: string): string[] {
  return pinIds.value.includes(current) ? pinIds.value : [current, ...pinIds.value]
}

function spotOf(c: PartControl) {
  return 'spot' in c ? c.spot : undefined
}

function spotText(c: PartControl): string {
  const spot = spotOf(c)
  if (!spot) return 'Only in the inspector'
  return spot.featureId ? `On ${spot.featureId}` : 'On the model'
}

/** A slider only turns something in 3D when it sits on a potentiometer. */
function onPotentiometer(c: PartControl): boolean {
  const id = spotOf(c)?.featureId
  return d.value.spec.features.some((f) => f.id === id && f.kind === 'potentiometer')
}

function togglePick(c: PartControl) {
  builder.startPickingControl(builder.pickingControlId === c.id ? null : c.id)
}

function setSpotSize(i: number, c: PartControl, ev: Event) {
  const spot = spotOf(c)
  const v = Number(val(ev))
  if (spot && Number.isFinite(v) && v > 0) {
    const size = Math.min(500, v)
    set(i, { spot: { ...spot, sizeMm: [size, size] } })
  }
}
</script>

<template>
  <section class="space-y-2.5 border-b border-cirku-border px-4 py-3.5" data-testid="part-controls">
    <div class="flex items-center justify-between">
      <h2 class="text-[11px] font-semibold uppercase tracking-wider text-cirku-muted">
        Controls ({{ d.controls.length }})
      </h2>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <button
            type="button"
            :class="smallBtnCls"
            :disabled="d.controls.length >= MAX_CONTROLS"
            aria-label="Add a control"
          >
            <Plus class="size-3" /> Add
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="min-w-44">
          <DropdownMenuItem v-for="k in KINDS" :key="k.kind" @select="builder.addControl(k.kind)">
            {{ k.label }}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>

    <p v-if="copyOf" class="text-xs text-cirku-text">Includes the controls of {{ copyOf }}.</p>
    <p v-else-if="d.controls.length === 0" class="text-xs text-cirku-muted">
      Add a button, slider or other control that people use while the simulation runs.
    </p>

    <div
      v-for="(c, i) in d.controls"
      :key="i"
      :data-control-id="c.id"
      :class="[
        'space-y-1.5 rounded-md border bg-cirku-subtle/40 p-2',
        builder.selectedControlId === c.id ? 'border-brand/60' : 'border-cirku-border',
      ]"
      @focusin="builder.selectedControlId = c.id"
      @click="builder.selectedControlId = c.id"
    >
      <div class="flex items-center gap-1">
        <span class="min-w-0 flex-1 truncate text-[11px] font-semibold">{{
          KIND_LABEL[c.kind]
        }}</span>
        <button
          type="button"
          aria-label="Move up"
          title="Move up"
          :class="iconBtnCls"
          :disabled="i === 0"
          @click.stop="builder.moveControl(i, -1)"
        >
          <ArrowUp class="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Move down"
          title="Move down"
          :class="iconBtnCls"
          :disabled="i === d.controls.length - 1"
          @click.stop="builder.moveControl(i, 1)"
        >
          <ArrowDown class="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Duplicate control"
          title="Duplicate"
          :class="iconBtnCls"
          :disabled="d.controls.length >= MAX_CONTROLS"
          @click.stop="builder.copyControl(i)"
        >
          <Copy class="size-3.5" />
        </button>
        <button
          type="button"
          aria-label="Remove control"
          title="Remove"
          class="p-1 text-cirku-muted hover:text-status-error"
          @click.stop="builder.removeControl(i)"
        >
          <Trash2 class="size-3.5" />
        </button>
      </div>

      <div class="grid grid-cols-2 gap-1.5">
        <label class="space-y-0.5"
          ><span :class="labelCls">Label</span>
          <input :value="c.label" maxlength="40" :class="inputCls" @change="setLabel(i, $event)"
        /></label>
        <label class="space-y-0.5"
          ><span :class="labelCls">Id (name in the script)</span>
          <input
            :value="c.id"
            maxlength="32"
            spellcheck="false"
            :class="[inputCls, 'font-mono']"
            @change="setId(i, $event)"
        /></label>
      </div>

      <div v-if="c.kind === 'slider' || c.kind === 'number'" class="grid grid-cols-3 gap-1.5">
        <label v-for="key in ['min', 'max', 'step'] as const" :key="key" class="space-y-0.5"
          ><span :class="labelCls">{{ { min: 'Min', max: 'Max', step: 'Step' }[key] }}</span>
          <input
            type="number"
            step="any"
            :value="c[key]"
            :class="inputCls"
            @change="setNum(i, key, $event)"
        /></label>
        <label class="space-y-0.5"
          ><span :class="labelCls">Start value</span>
          <input
            type="number"
            step="any"
            :value="c.start"
            :class="inputCls"
            @change="setNum(i, 'start', $event)"
        /></label>
        <label class="space-y-0.5"
          ><span :class="labelCls">Unit</span>
          <input
            :value="c.unit ?? ''"
            maxlength="12"
            :class="inputCls"
            @change="set(i, { unit: val($event).trim() || undefined })"
        /></label>
      </div>

      <label v-if="c.kind === 'slider'" class="flex cursor-pointer items-center gap-2 text-xs">
        <input
          type="checkbox"
          class="size-3.5 accent-brand"
          :checked="c.springBack"
          @change="set(i, { springBack: ($event.target as HTMLInputElement).checked })"
        />
        Spring back when released
      </label>
      <label v-if="c.kind === 'switch'" class="flex cursor-pointer items-center gap-2 text-xs">
        <input
          type="checkbox"
          class="size-3.5 accent-brand"
          :checked="c.start"
          @change="set(i, { start: ($event.target as HTMLInputElement).checked })"
        />
        Starts on
      </label>

      <div v-if="c.kind === 'text'" class="grid grid-cols-[1fr_88px] gap-1.5">
        <label class="space-y-0.5"
          ><span :class="labelCls">Start value</span>
          <input
            :value="c.start"
            :maxlength="c.maxLength"
            :class="inputCls"
            @change="set(i, { start: val($event) })"
        /></label>
        <label class="space-y-0.5"
          ><span :class="labelCls">Max length</span>
          <input
            type="number"
            min="1"
            :max="PART_CONTROL_LIMITS.maxTextLength"
            :value="c.maxLength"
            :class="inputCls"
            @change="setNum(i, 'maxLength', $event)"
        /></label>
      </div>

      <div v-if="c.kind === 'tap'" class="space-y-1">
        <div :class="['grid grid-cols-[1fr_1fr_auto] gap-1', labelCls]">
          <span>Object</span><span>Value in the script</span><span class="w-5" />
        </div>
        <div
          v-for="(o, n) in c.objects"
          :key="n"
          class="grid grid-cols-[1fr_1fr_auto] items-center gap-1"
        >
          <input
            :value="o.name"
            maxlength="40"
            aria-label="Object name"
            :class="inputCls"
            @change="setObject(i, c, n, { name: val($event).trim() || o.name })"
          />
          <input
            :value="o.value"
            aria-label="Object value"
            :class="[inputCls, 'font-mono']"
            @change="setObject(i, c, n, { value: parseObjectValue(val($event)) })"
          />
          <button
            type="button"
            aria-label="Remove object"
            :class="iconBtnCls"
            :disabled="c.objects.length === 1"
            @click.stop="set(i, { objects: c.objects.filter((_, at) => at !== n) })"
          >
            <X class="size-3.5" />
          </button>
        </div>
        <button
          type="button"
          :class="smallBtnCls"
          :disabled="c.objects.length >= PART_CONTROL_LIMITS.maxObjects"
          @click="addObject(i, c)"
        >
          <Plus class="size-3" /> Object
        </button>
      </div>

      <template v-if="'action' in c">
        <label class="block space-y-0.5"
          ><span :class="labelCls">What it does</span>
          <select :value="c.action.kind" :class="inputCls" @change="setAction(i, c, val($event))">
            <option value="script">Send to the script</option>
            <option v-if="c.kind !== 'slider'" value="connect_pins" :disabled="pinIds.length < 2">
              Connect two pins
            </option>
            <option v-else value="set_voltage" :disabled="pinIds.length === 0">
              Set a pin's voltage
            </option>
          </select>
        </label>
        <div
          v-if="c.kind !== 'slider' && c.action.kind === 'connect_pins'"
          class="grid grid-cols-2 gap-1.5"
        >
          <select
            v-for="side in [0, 1] as const"
            :key="side"
            :value="c.action.pins[side]"
            :aria-label="side === 0 ? 'First pin' : 'Second pin'"
            :class="inputCls"
            @change="setJoinedPin(i, c, side, val($event))"
          >
            <option v-for="id in pinChoices(c.action.pins[side])" :key="id" :value="id">
              {{ id }}
            </option>
          </select>
        </div>
        <div
          v-if="c.kind === 'slider' && c.action.kind === 'set_voltage'"
          class="grid grid-cols-3 gap-1.5"
        >
          <label class="space-y-0.5"
            ><span :class="labelCls">Pin</span>
            <select
              :value="c.action.pin"
              :class="inputCls"
              @change="setVoltage(i, c, { pin: val($event) })"
            >
              <option v-for="id in pinChoices(c.action.pin)" :key="id" :value="id">
                {{ id }}
              </option>
            </select></label
          >
          <label v-for="key in ['atMin', 'atMax'] as const" :key="key" class="space-y-0.5"
            ><span :class="labelCls">{{ key === 'atMin' ? 'Volts at min' : 'Volts at max' }}</span>
            <input
              type="number"
              step="0.1"
              min="0"
              :value="c.action[key]"
              :class="inputCls"
              @change="setVolts(i, c, key, $event)"
          /></label>
        </div>
      </template>

      <div v-if="controlHasSpot(c)" class="space-y-1.5">
        <div class="flex items-center gap-1.5">
          <span class="min-w-0 flex-1 truncate text-[11px] text-cirku-muted">{{
            spotText(c)
          }}</span>
          <button
            v-if="c.spot"
            type="button"
            aria-label="Take it off the model"
            title="Take it off the model"
            :class="iconBtnCls"
            @click.stop="set(i, { spot: undefined })"
          >
            <X class="size-3.5" />
          </button>
          <button
            type="button"
            :class="[
              smallBtnCls,
              builder.pickingControlId === c.id && 'border-brand bg-brand-subtle text-brand',
            ]"
            @click.stop="togglePick(c)"
          >
            <Crosshair class="size-3.5" />
            {{ builder.pickingControlId === c.id ? 'Cancel' : 'Pick on model' }}
          </button>
        </div>
        <button
          v-if="c.kind === 'slider' && d.modelSource === 'spec' && !onPotentiometer(c)"
          type="button"
          :class="smallBtnCls"
          title="Adds a potentiometer to the board; this slider turns it in 3D"
          @click.stop="builder.addPotentiometerFor(i)"
        >
          <Plus class="size-3" /> Put a potentiometer on the board
        </button>
        <label
          v-if="c.spot && c.spot.featureId === undefined"
          class="flex items-center gap-2 text-xs"
        >
          <span :class="labelCls">Spot size mm</span>
          <input
            type="number"
            min="0.5"
            step="0.5"
            :value="c.spot.sizeMm[0]"
            :class="[inputCls, 'w-20']"
            @change="setSpotSize(i, c, $event)"
          />
        </label>
      </div>
    </div>
  </section>
</template>
