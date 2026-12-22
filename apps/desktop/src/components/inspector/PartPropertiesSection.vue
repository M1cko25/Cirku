<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Eye, EyeOff, RotateCcw } from '@lucide/vue'
import { getPropertyMeta, type PropertyMeta, type ReadOnlyPropertyMeta } from '@cirku/parts'
import type { PartInstance } from '@cirku/project-format'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import {
  formatPropertyNumber,
  formatReadOnlyPropertyValue,
  parsePropertyNumber,
} from '@/services/propertyUnits'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const props = defineProps<{
  part: PartInstance
  manifestProperties: Readonly<Record<string, unknown>>
  pinCount: number
  fidelity: string
  /** Property keys edited elsewhere in the inspector (e.g. the bench supply Output section). */
  excludeKeys?: readonly string[]
}>()

const projectStore = useProjectStore()
const simStore = useSimulationStore()

/** Parts whose settings are only read when a run starts (Wi-Fi router): locked while running. */
const LOCKED_WHILE_RUNNING_PART_IDS = ['wifi_router']

interface EditablePropertyRow {
  key: string
  meta: Exclude<PropertyMeta, ReadOnlyPropertyMeta>
  defaultValue: unknown
  value: unknown
  isOverridden: boolean
}

interface ReadOnlyPropertyRow {
  key: string
  label: string
  formattedValue: string
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b))
  }
  return Object.is(a, b)
}

const propertyRows = computed(() => {
  const editable: EditablePropertyRow[] = []
  const readOnly: ReadOnlyPropertyRow[] = []
  const seen = new Set<string>()

  const pushEntry = (key: string, defaultValue: unknown) => {
    seen.add(key)
    const hasOverride = Object.hasOwn(props.part.properties, key)
    const effective = hasOverride ? props.part.properties[key] : defaultValue
    const meta: PropertyMeta = getPropertyMeta(key, defaultValue)

    if (meta.kind === 'read-only') {
      readOnly.push({
        key,
        label: meta.label,
        formattedValue: formatReadOnlyPropertyValue(effective, meta as ReadOnlyPropertyMeta),
      })
      return
    }

    editable.push({
      key,
      meta,
      defaultValue,
      value: effective,
      isOverridden: hasOverride && !valuesEqual(effective, defaultValue),
    })
  }

  for (const [key, defaultValue] of Object.entries(props.manifestProperties)) {
    if (props.excludeKeys?.includes(key)) {
      seen.add(key)
      continue
    }
    pushEntry(key, defaultValue)
  }

  // Any extra override keys not in the manifest fall back to plain read-only rows.
  for (const [key, value] of Object.entries(props.part.properties)) {
    if (seen.has(key) || props.excludeKeys?.includes(key)) continue
    const meta = getPropertyMeta(key)
    readOnly.push({
      key,
      label: meta.label,
      formattedValue: formatReadOnlyPropertyValue(value, {
        kind: 'read-only',
        label: meta.label,
      }),
    })
  }

  // Always show hardware facts (pin count, fidelity) in grey at the end.
  readOnly.push({
    key: '__pin_count',
    label: 'Pin count',
    formattedValue: String(props.pinCount),
  })
  readOnly.push({
    key: '__fidelity',
    label: 'Fidelity',
    formattedValue: props.fidelity,
  })

  return { editable, readOnly }
})

/** Text rows are always locked while running; router settings are locked as a whole. */
function isRowLocked(row: EditablePropertyRow): boolean {
  if (!simStore.isEditingLocked) return false
  return row.meta.kind === 'text' || LOCKED_WHILE_RUNNING_PART_IDS.includes(props.part.partId)
}

const textDrafts = ref<Record<string, string>>({})
const revealed = ref<Record<string, boolean>>({})

function syncTextDrafts() {
  const next: Record<string, string> = {}
  for (const row of propertyRows.value.editable) {
    if (row.meta.kind === 'text') next[row.key] = String(row.value ?? '')
  }
  textDrafts.value = next
}

watch(
  () => [props.part.id, props.part.properties, props.manifestProperties],
  () => syncTextDrafts(),
  { immediate: true, deep: true },
)

watch(
  () => props.part.id,
  () => {
    revealed.value = {}
  },
)

function onTextInput(key: string, value: string) {
  textDrafts.value = { ...textDrafts.value, [key]: value }
}

function commitText(row: EditablePropertyRow) {
  if (row.meta.kind !== 'text') return
  if (isRowLocked(row)) {
    syncTextDrafts()
    return
  }
  let next = textDrafts.value[row.key] ?? ''
  if (!row.meta.secret) next = next.trim()
  if (row.meta.maxLength !== undefined) next = next.slice(0, row.meta.maxLength)
  if (!next && !row.meta.allowEmpty) {
    syncTextDrafts()
    return
  }
  textDrafts.value = { ...textDrafts.value, [row.key]: next }
  if (next === row.value) return
  projectStore.run('set_part_property', {
    id: props.part.id,
    key: row.key,
    value: valuesEqual(next, row.defaultValue) ? null : next,
  })
}

function revertText(row: EditablePropertyRow, event: KeyboardEvent) {
  textDrafts.value = { ...textDrafts.value, [row.key]: String(row.value ?? '') }
  ;(event.target as HTMLInputElement | null)?.blur()
}

function toggleReveal(key: string) {
  revealed.value = { ...revealed.value, [key]: !revealed.value[key] }
}

const numberDrafts = ref<Record<string, string>>({})
const numberInvalid = ref<Record<string, boolean>>({})

function syncNumberDrafts() {
  const nextDrafts: Record<string, string> = {}
  for (const row of propertyRows.value.editable) {
    if (row.meta.kind === 'number' && typeof row.value === 'number') {
      nextDrafts[row.key] = formatPropertyNumber(row.value, row.meta)
    }
  }
  numberDrafts.value = nextDrafts
  numberInvalid.value = {}
}

watch(
  () => [props.part.id, props.part.properties, props.manifestProperties],
  () => syncNumberDrafts(),
  { immediate: true, deep: true },
)

function onNumberInput(key: string, value: string) {
  numberDrafts.value = { ...numberDrafts.value, [key]: value }
  if (numberInvalid.value[key]) {
    numberInvalid.value = { ...numberInvalid.value, [key]: false }
  }
}

function commitNumber(row: EditablePropertyRow) {
  if (row.meta.kind !== 'number') return
  const raw = numberDrafts.value[row.key] ?? ''
  const parsed = parsePropertyNumber(raw, row.meta)
  if (parsed === null) {
    numberInvalid.value = { ...numberInvalid.value, [row.key]: true }
    return
  }
  numberInvalid.value = { ...numberInvalid.value, [row.key]: false }
  const formatted = formatPropertyNumber(parsed, row.meta)
  numberDrafts.value = { ...numberDrafts.value, [row.key]: formatted }

  if (typeof row.value === 'number' && valuesEqual(parsed, row.value)) {
    return
  }
  const nextValue = valuesEqual(parsed, row.defaultValue) ? null : parsed
  projectStore.run('set_part_property', {
    id: props.part.id,
    key: row.key,
    value: nextValue,
  })
}

function revertNumber(row: EditablePropertyRow, event: KeyboardEvent) {
  if (row.meta.kind !== 'number' || typeof row.value !== 'number') return
  numberDrafts.value = {
    ...numberDrafts.value,
    [row.key]: formatPropertyNumber(row.value, row.meta),
  }
  numberInvalid.value = { ...numberInvalid.value, [row.key]: false }
  ;(event.target as HTMLInputElement | null)?.blur()
}

function selectedChoiceLabel(row: EditablePropertyRow): string {
  if (row.meta.kind !== 'choice') return String(row.value ?? '')
  return row.meta.options.find((o) => o.value === row.value)?.label ?? String(row.value ?? '')
}

function commitChoice(row: EditablePropertyRow, nextVal: unknown) {
  if (typeof nextVal !== 'string' || nextVal === row.value) return
  projectStore.run('set_part_property', {
    id: props.part.id,
    key: row.key,
    value: valuesEqual(nextVal, row.defaultValue) ? null : nextVal,
  })
}

function commitBoolean(row: EditablePropertyRow, nextVal: boolean) {
  if (nextVal === Boolean(row.value)) return
  projectStore.run('set_part_property', {
    id: props.part.id,
    key: row.key,
    value: valuesEqual(nextVal, row.defaultValue) ? null : nextVal,
  })
}

function commitColor(row: EditablePropertyRow, colorValue: string) {
  if (colorValue === row.value) return
  projectStore.run('set_part_property', {
    id: props.part.id,
    key: row.key,
    value: valuesEqual(colorValue, row.defaultValue) ? null : colorValue,
  })
}

function resetProperty(key: string) {
  projectStore.run('set_part_property', {
    id: props.part.id,
    key,
    value: null,
  })
}
</script>

<template>
  <section aria-label="Properties" class="space-y-2.5">
    <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Properties</h3>

    <!-- Editable properties -->
    <div v-if="propertyRows.editable.length > 0" class="space-y-2">
      <div
        v-for="row in propertyRows.editable"
        :key="row.key"
        class="group rounded-md px-1.5 py-1 -mx-1.5 transition-colors hover:bg-cirku-subtle/60"
      >
        <div
          :class="[
            'flex items-center justify-between gap-2',
            row.meta.kind === 'color' ? 'flex-wrap gap-y-1.5' : '',
          ]"
        >
          <span class="flex min-w-0 items-center gap-1.5">
            <span
              v-if="row.isOverridden"
              data-testid="modified-dot"
              class="size-1.5 shrink-0 rounded-full bg-brand"
              title="Modified from default"
            />
            <span class="truncate text-xs text-cirku-text">{{ row.meta.label }}</span>
          </span>

          <!-- Number input with unit/prefix support -->
          <input
            v-if="row.meta.kind === 'number'"
            type="text"
            :value="numberDrafts[row.key] ?? ''"
            :aria-label="row.meta.label"
            :aria-invalid="Boolean(numberInvalid[row.key])"
            :disabled="isRowLocked(row)"
            :class="[
              'h-7 w-[112px] shrink-0 rounded-md border bg-cirku-panel px-2 text-right font-mono text-xs transition-colors outline-none disabled:cursor-not-allowed disabled:opacity-60',
              numberInvalid[row.key]
                ? 'border-status-error bg-red-50/70 text-status-error focus:border-status-error focus:ring-2 focus:ring-status-error/20'
                : 'border-cirku-border text-cirku-text focus:border-brand focus:ring-2 focus:ring-brand/15',
            ]"
            @input="onNumberInput(row.key, ($event.target as HTMLInputElement).value)"
            @keydown.enter="commitNumber(row)"
            @keydown.esc.prevent="revertNumber(row, $event)"
            @blur="commitNumber(row)"
          />

          <!-- Choice dropdown -->
          <div v-else-if="row.meta.kind === 'choice'" class="w-[126px] shrink-0">
            <Select
              :model-value="String(row.value)"
              :disabled="isRowLocked(row)"
              @update:model-value="commitChoice(row, $event)"
            >
              <SelectTrigger :aria-label="row.meta.label">
                <SelectValue>{{ selectedChoiceLabel(row) }}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem v-for="opt in row.meta.options" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <!-- Boolean switch -->
          <Switch
            v-else-if="row.meta.kind === 'boolean'"
            :model-value="Boolean(row.value)"
            :aria-label="row.meta.label"
            :disabled="isRowLocked(row)"
            @update:model-value="commitBoolean(row, $event)"
          />

          <!-- Text (SSID) and secret text (password, masked with a reveal toggle) -->
          <div
            v-else-if="row.meta.kind === 'text'"
            class="flex h-7 w-[140px] shrink-0 items-center rounded-md border border-cirku-border bg-cirku-panel transition-colors focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15"
          >
            <input
              :type="row.meta.secret && !revealed[row.key] ? 'password' : 'text'"
              :value="textDrafts[row.key] ?? ''"
              :aria-label="row.meta.label"
              :maxlength="row.meta.maxLength"
              :disabled="isRowLocked(row)"
              :title="isRowLocked(row) ? 'Stop the simulation to edit' : undefined"
              :placeholder="row.meta.allowEmpty ? 'None' : undefined"
              autocomplete="off"
              spellcheck="false"
              class="h-full w-full min-w-0 bg-transparent px-2 font-mono text-xs text-cirku-text outline-none disabled:cursor-not-allowed disabled:opacity-60"
              @input="onTextInput(row.key, ($event.target as HTMLInputElement).value)"
              @keydown.enter="($event.target as HTMLInputElement).blur()"
              @keydown.esc.prevent="revertText(row, $event)"
              @blur="commitText(row)"
            />
            <button
              v-if="row.meta.secret"
              type="button"
              :aria-label="revealed[row.key] ? `Hide ${row.meta.label}` : `Show ${row.meta.label}`"
              :aria-pressed="Boolean(revealed[row.key])"
              class="inline-flex size-6 shrink-0 items-center justify-center rounded text-cirku-muted hover:text-cirku-text"
              @click="toggleReveal(row.key)"
            >
              <EyeOff v-if="revealed[row.key]" class="size-3.5" />
              <Eye v-else class="size-3.5" />
            </button>
          </div>

          <!-- LED color swatches -->
          <div
            v-else-if="row.meta.kind === 'color'"
            role="radiogroup"
            :aria-label="row.meta.label"
            class="flex items-center gap-1.5"
          >
            <button
              v-for="swatch in row.meta.swatches"
              :key="swatch.value"
              type="button"
              role="radio"
              :aria-label="swatch.label"
              :aria-checked="String(row.value).toLowerCase() === swatch.value"
              :title="swatch.label"
              :style="{ backgroundColor: swatch.swatchHex }"
              :class="[
                'size-5 rounded-full border transition-transform hover:scale-110 focus:outline-none',
                swatch.value === 'white' ? 'border-cirku-border-strong' : 'border-black/15',
                String(row.value).toLowerCase() === swatch.value
                  ? 'ring-2 ring-brand ring-offset-1 ring-offset-cirku-panel'
                  : '',
              ]"
              @click="commitColor(row, swatch.value)"
            />
          </div>
        </div>

        <!-- Hover-revealed Reset to default link for modified rows -->
        <div
          v-if="row.isOverridden"
          class="mt-1 hidden justify-end group-focus-within:flex group-hover:flex"
        >
          <button
            type="button"
            :aria-label="`Reset ${row.meta.label} to default`"
            :disabled="isRowLocked(row)"
            class="inline-flex items-center gap-1 text-[11px] font-medium text-brand hover:underline focus:outline-none"
            @click="resetProperty(row.key)"
          >
            <RotateCcw class="size-2.5" />
            <span>Reset to default</span>
          </button>
        </div>
      </div>
    </div>

    <!-- Read-only hardware facts (shown in grey at the end) -->
    <div
      v-if="propertyRows.readOnly.length > 0"
      :class="[
        'space-y-1.5',
        propertyRows.editable.length > 0 ? 'border-t border-cirku-border/70 pt-2' : '',
      ]"
    >
      <div
        v-for="fact in propertyRows.readOnly"
        :key="fact.key"
        class="flex items-baseline justify-between gap-2 text-xs text-cirku-muted"
      >
        <span class="shrink-0">{{ fact.label }}</span>
        <span
          class="min-w-0 truncate text-right font-mono text-[11px] text-cirku-muted"
          :title="fact.formattedValue"
        >
          {{ fact.formattedValue }}
        </span>
      </div>
    </div>
  </section>
</template>
