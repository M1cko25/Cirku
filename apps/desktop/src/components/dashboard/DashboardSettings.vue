<script setup lang="ts">
import { computed } from 'vue'
import { Trash2 } from '@lucide/vue'
import type { DashboardWidget } from '@cirku/project-format'
import { widgetKind } from '@/services/dashboard'
import { useProjectStore } from '@/stores/project'

const props = defineProps<{ widget: DashboardWidget; locked: boolean }>()
const emit = defineEmits<{ remove: [] }>()
const projectStore = useProjectStore()

type TextKey = 'title' | 'topic' | 'field' | 'unit' | 'publishTopic' | 'onPayload' | 'offPayload'
type NumberKey = 'min' | 'max' | 'windowSec'

const kindLabel = computed(() => widgetKind(props.widget.type).label)
const isSwitch = computed(() => props.widget.type === 'switch')

function commitText(key: TextKey, event: Event) {
  const input = event.target as HTMLInputElement
  const value = input.value
  if ((props.widget[key] ?? '') === value) return
  // Title and topic are required strings; the rest clear with an empty value.
  const patch = key === 'title' || key === 'topic' ? value : value === '' ? null : value
  projectStore.run('update_dashboard_widget', { id: props.widget.id, [key]: patch })
}

function commitNumber(key: NumberKey, event: Event) {
  const input = event.target as HTMLInputElement
  const raw = input.value.trim()
  const current = props.widget[key]
  if (raw === '') {
    if (current !== undefined) {
      projectStore.run('update_dashboard_widget', { id: props.widget.id, [key]: null })
    }
    return
  }
  const n = Number(raw)
  if (!Number.isFinite(n) || (key === 'windowSec' && n <= 0)) {
    input.value = current === undefined ? '' : String(current)
    return
  }
  if (n !== current) projectStore.run('update_dashboard_widget', { id: props.widget.id, [key]: n })
}

const inputClass =
  'h-7 w-full rounded-md border border-cirku-border bg-cirku-panel px-2 font-mono text-xs text-cirku-text transition-colors outline-none placeholder:text-cirku-muted/70 focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:cursor-not-allowed disabled:bg-cirku-subtle disabled:opacity-60'

function blurOnEnter(event: KeyboardEvent) {
  ;(event.target as HTMLInputElement).blur()
}
</script>

<template>
  <div :key="widget.id" class="flex flex-col gap-3 p-3" data-testid="dashboard-settings">
    <div class="flex items-center justify-between gap-2">
      <h3 class="text-[10px] font-semibold tracking-wider text-cirku-muted uppercase">
        {{ kindLabel }}
      </h3>
      <span class="font-mono text-[10px] text-cirku-muted">{{ widget.id }}</span>
    </div>

    <p
      v-if="locked"
      class="rounded-md bg-cirku-subtle px-2 py-1.5 text-[11px] leading-snug text-cirku-muted"
    >
      Stop the simulation to edit the dashboard.
    </p>

    <label class="flex flex-col gap-1">
      <span class="text-xs text-cirku-text">Title</span>
      <input
        :value="widget.title"
        type="text"
        maxlength="100"
        aria-label="Widget title"
        :disabled="locked"
        :class="inputClass"
        @change="commitText('title', $event)"
        @keydown.enter="blurOnEnter"
      />
    </label>

    <label class="flex flex-col gap-1">
      <span class="text-xs text-cirku-text">{{ isSwitch ? 'State topic' : 'MQTT topic' }}</span>
      <input
        :value="widget.topic"
        type="text"
        maxlength="256"
        aria-label="MQTT topic"
        placeholder="home/room/temp"
        :disabled="locked"
        :class="inputClass"
        @change="commitText('topic', $event)"
        @keydown.enter="blurOnEnter"
      />
    </label>

    <template v-if="isSwitch">
      <label class="flex flex-col gap-1">
        <span class="text-xs text-cirku-text">Publish topic</span>
        <input
          :value="widget.publishTopic ?? ''"
          type="text"
          maxlength="256"
          aria-label="Publish topic"
          :placeholder="widget.topic || 'Same as state topic'"
          :disabled="locked"
          :class="inputClass"
          @change="commitText('publishTopic', $event)"
          @keydown.enter="blurOnEnter"
        />
      </label>
      <div class="grid grid-cols-2 gap-2">
        <label class="flex flex-col gap-1">
          <span class="text-xs text-cirku-text">ON message</span>
          <input
            :value="widget.onPayload ?? ''"
            type="text"
            maxlength="256"
            aria-label="ON message"
            placeholder="ON"
            :disabled="locked"
            :class="inputClass"
            @change="commitText('onPayload', $event)"
            @keydown.enter="blurOnEnter"
          />
        </label>
        <label class="flex flex-col gap-1">
          <span class="text-xs text-cirku-text">OFF message</span>
          <input
            :value="widget.offPayload ?? ''"
            type="text"
            maxlength="256"
            aria-label="OFF message"
            placeholder="OFF"
            :disabled="locked"
            :class="inputClass"
            @change="commitText('offPayload', $event)"
            @keydown.enter="blurOnEnter"
          />
        </label>
      </div>
    </template>

    <template v-else>
      <label class="flex flex-col gap-1">
        <span class="text-xs text-cirku-text">JSON field</span>
        <input
          :value="widget.field ?? ''"
          type="text"
          maxlength="128"
          aria-label="JSON field"
          placeholder="Plain number (or e.g. data.temp)"
          :disabled="locked"
          :class="inputClass"
          @change="commitText('field', $event)"
          @keydown.enter="blurOnEnter"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-xs text-cirku-text">Unit</span>
        <input
          :value="widget.unit ?? ''"
          type="text"
          maxlength="16"
          aria-label="Unit"
          placeholder="°C"
          :disabled="locked"
          :class="inputClass"
          @change="commitText('unit', $event)"
          @keydown.enter="blurOnEnter"
        />
      </label>
    </template>

    <div v-if="widget.type === 'gauge'" class="grid grid-cols-2 gap-2">
      <label class="flex flex-col gap-1">
        <span class="text-xs text-cirku-text">Min</span>
        <input
          :value="widget.min ?? ''"
          type="number"
          aria-label="Min"
          :disabled="locked"
          :class="inputClass"
          @change="commitNumber('min', $event)"
          @keydown.enter="blurOnEnter"
        />
      </label>
      <label class="flex flex-col gap-1">
        <span class="text-xs text-cirku-text">Max</span>
        <input
          :value="widget.max ?? ''"
          type="number"
          aria-label="Max"
          :disabled="locked"
          :class="inputClass"
          @change="commitNumber('max', $event)"
          @keydown.enter="blurOnEnter"
        />
      </label>
    </div>

    <label v-if="widget.type === 'line_chart'" class="flex flex-col gap-1">
      <span class="text-xs text-cirku-text">Time window (s)</span>
      <input
        :value="widget.windowSec ?? ''"
        type="number"
        min="1"
        aria-label="Time window"
        placeholder="60"
        :disabled="locked"
        :class="inputClass"
        @change="commitNumber('windowSec', $event)"
        @keydown.enter="blurOnEnter"
      />
    </label>

    <button
      type="button"
      :disabled="locked"
      class="mt-1 inline-flex h-7 items-center justify-center gap-1.5 rounded-md border border-cirku-border text-xs font-medium text-status-error transition-colors hover:bg-status-error/10 disabled:cursor-not-allowed disabled:opacity-40"
      @click="emit('remove')"
    >
      <Trash2 class="size-3.5" />
      Delete widget
    </button>
  </div>
</template>
