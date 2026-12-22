<script setup lang="ts">
import { computed } from 'vue'
import type { PartInstance } from '@cirku/project-format'
import type { PartControl, PartControlOf, PartControlValue } from '@cirku/parts/sdk'
import { Switch } from '@/components/ui/switch'
import { getEffectiveManifestCatalog } from '@/services/partsCatalog'
import { useSimulationStore } from '@/stores/simulation'

/**
 * Controls of a user-built part (Custom Controls v1, B): live while the simulation runs, and this
 * part's start values while it is stopped.
 */
const props = defineProps<{ part: PartInstance }>()

const simStore = useSimulationStore()

const controls = computed(
  () => getEffectiveManifestCatalog().get(props.part.partId)?.controls ?? [],
)
const values = computed(() => simStore.getControlValues(props.part))
const scriptStopped = computed(
  () => simStore.isLive && simStore.partVisualByPartId[props.part.id]?.kind === 'script',
)
const usable = computed(() => !scriptStopped.value)

/** Buttons in a row sit side by side, so a keypad looks like a keypad. */
const groups = computed(() => {
  const out: { buttons: PartControlOf<'button'>[] | null; control: PartControl }[] = []
  for (const c of controls.value) {
    const last = out.at(-1)
    if (c.kind === 'button' && last?.buttons) last.buttons.push(c)
    else out.push({ buttons: c.kind === 'button' ? [c] : null, control: c })
  }
  return out
})

/** Up to four short labels fit in a row; three-wide pads (12 keys) stay three wide. */
function columns(buttons: readonly PartControl[]): string {
  const longest = Math.max(...buttons.map((b) => b.label.length))
  if (longest > 16 || buttons.length === 1) return 'grid-cols-1'
  if (longest > 8 || buttons.length === 2) return 'grid-cols-2'
  return buttons.length % 4 !== 0 && buttons.length % 3 === 0
    ? 'grid-cols-3'
    : keypadColumns(buttons)
}
function keypadColumns(buttons: readonly PartControl[]): string {
  // 12 divides by both: a phone keypad (1 2 3 / 4 5 6) reads its second row from 4.
  return buttons.length === 12 && buttons[3]?.label === '4' ? 'grid-cols-3' : 'grid-cols-4'
}

function send(control: PartControl, value: PartControlValue) {
  void simStore.setControl(props.part.id, control.id, value)
}

function onSlide(c: PartControlOf<'slider'>, event: Event, done: boolean) {
  // While stopped each change is an undo step, so it is saved once, when the slider is let go.
  if (!done && !simStore.isLive) return
  if (done && simStore.isLive && c.springBack) return send(c, c.start)
  send(c, Number((event.target as HTMLInputElement).value))
}

function onNumber(c: PartControlOf<'number'>, event: Event) {
  const input = event.target as HTMLInputElement
  const v = Number(input.value)
  if (input.value.trim() === '' || !Number.isFinite(v)) {
    input.value = String(values.value[c.id])
    return
  }
  const next = Math.min(c.max, Math.max(c.min, v))
  input.value = String(next)
  send(c, next)
}

function heldObject(c: PartControlOf<'tap'>): string | null {
  const v = values.value[c.id]
  return typeof v === 'string' ? v : null
}

function pickObject(c: PartControlOf<'tap'>, event: Event) {
  const name = (event.target as HTMLSelectElement).value
  simStore.chooseTapObject(props.part.id, c.id, name)
  if (heldObject(c) !== null) send(c, name)
}

function hold(c: PartControlOf<'tap'>, on: boolean) {
  send(c, on ? simStore.getTapObject(props.part.id, c) : null)
}
</script>

<template>
  <section class="space-y-2.5" aria-label="Controls">
    <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
      {{ simStore.isLive ? 'Live Control' : 'Controls' }}
    </h3>

    <template v-for="(g, n) in groups" :key="n">
      <div v-if="g.buttons" :class="['grid gap-1.5', columns(g.buttons)]">
        <button
          v-for="b in g.buttons"
          :key="b.id"
          type="button"
          :disabled="!simStore.isLive || !usable"
          :aria-pressed="values[b.id] === true"
          :title="simStore.isLive ? b.label : 'Run to use'"
          :class="[
            'flex h-8 min-w-0 items-center justify-center rounded-md border px-1.5 text-xs font-medium transition-colors select-none disabled:cursor-not-allowed disabled:opacity-45',
            values[b.id] === true
              ? 'border-brand bg-brand text-white'
              : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
          ]"
          @pointerdown.prevent="send(b, true)"
          @pointerup="send(b, false)"
          @pointerleave="values[b.id] === true && send(b, false)"
          @pointercancel="send(b, false)"
          @keydown.space.prevent="!$event.repeat && send(b, true)"
          @keyup.space.prevent="send(b, false)"
          @blur="values[b.id] === true && send(b, false)"
        >
          <span class="truncate">{{ b.label }}</span>
        </button>
      </div>

      <div
        v-else-if="g.control.kind === 'switch'"
        class="flex items-center justify-between gap-2 text-xs text-cirku-text"
      >
        <span class="min-w-0 truncate">{{ g.control.label }}</span>
        <Switch
          :model-value="values[g.control.id] === true"
          :disabled="!usable"
          :aria-label="g.control.label"
          @update:model-value="send(g.control, Boolean($event))"
        />
      </div>

      <div v-else-if="g.control.kind === 'slider'" class="space-y-1.5">
        <div class="flex items-center justify-between gap-2 text-xs">
          <span class="min-w-0 truncate text-cirku-muted">{{ g.control.label }}</span>
          <span class="shrink-0 font-mono font-medium text-cirku-text">
            {{ values[g.control.id] }}{{ g.control.unit ? ` ${g.control.unit}` : '' }}
          </span>
        </div>
        <input
          type="range"
          :min="g.control.min"
          :max="g.control.max"
          :step="g.control.step"
          :value="values[g.control.id]"
          :disabled="!usable"
          :aria-label="g.control.label"
          class="h-1.5 w-full cursor-pointer accent-brand disabled:cursor-not-allowed disabled:opacity-45"
          @input="onSlide(g.control, $event, false)"
          @change="onSlide(g.control, $event, true)"
        />
      </div>

      <label
        v-else-if="g.control.kind === 'number'"
        class="flex items-center justify-between gap-2 text-xs text-cirku-text"
      >
        <span class="min-w-0 truncate">{{ g.control.label }}</span>
        <span class="flex shrink-0 items-center gap-1.5">
          <input
            type="number"
            :min="g.control.min"
            :max="g.control.max"
            :step="g.control.step"
            :value="values[g.control.id]"
            :disabled="!usable"
            class="h-7 w-[92px] rounded-md border border-cirku-border bg-cirku-panel px-2 text-right font-mono text-xs text-cirku-text focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 disabled:opacity-60"
            @keydown.enter="($event.target as HTMLInputElement).blur()"
            @change="onNumber(g.control, $event)"
          />
          <span v-if="g.control.unit" class="text-cirku-muted">{{ g.control.unit }}</span>
        </span>
      </label>

      <label v-else-if="g.control.kind === 'text'" class="block space-y-1 text-xs text-cirku-text">
        <span>{{ g.control.label }}</span>
        <input
          type="text"
          :maxlength="g.control.maxLength"
          :value="values[g.control.id]"
          :disabled="!usable"
          class="h-7 w-full rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 disabled:opacity-60"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @change="send(g.control, ($event.target as HTMLInputElement).value)"
        />
      </label>

      <div v-else-if="g.control.kind === 'tap'" class="space-y-2">
        <label class="flex items-center justify-between gap-2 text-xs text-cirku-text">
          <span class="min-w-0 truncate">{{ g.control.label }}</span>
          <select
            :value="simStore.getTapObject(part.id, g.control)"
            :aria-label="`Object for ${g.control.label}`"
            class="h-7 w-[150px] shrink-0 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
            @change="pickObject(g.control, $event)"
          >
            <option v-for="o in g.control.objects" :key="o.name" :value="o.name">
              {{ o.name }}
            </option>
          </select>
        </label>
        <button
          type="button"
          :disabled="!simStore.isLive || !usable"
          :title="simStore.isLive ? undefined : 'Run to use'"
          :class="[
            'inline-flex h-8 w-full items-center justify-center rounded-md border text-xs font-medium transition-colors select-none disabled:cursor-not-allowed disabled:opacity-45',
            simStore.isTapping(part.id, g.control.id)
              ? 'border-brand bg-brand text-white'
              : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
          ]"
          @click="
            void simStore.tapControl(
              part.id,
              g.control.id,
              simStore.getTapObject(part.id, g.control),
            )
          "
        >
          Tap
        </button>
        <div class="flex items-center justify-between text-xs text-cirku-text">
          <span>Hold on part</span>
          <Switch
            :model-value="
              heldObject(g.control) !== null && !simStore.isTapping(part.id, g.control.id)
            "
            :disabled="!simStore.isLive || !usable"
            :aria-label="`Hold on ${g.control.label}`"
            @update:model-value="hold(g.control, Boolean($event))"
          />
        </div>
      </div>
    </template>

    <p v-if="!simStore.isLive" class="text-[11px] text-cirku-muted">
      These are the start values. Run the simulation to press and tap.
    </p>
    <p v-else-if="scriptStopped" class="text-[11px] text-status-error">Script stopped</p>
  </section>
</template>
