<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { DashboardWidget } from '@cirku/project-format'
import { switchStateFromPayload } from '@/services/dashboard'
import { useSimulationStore } from '@/stores/simulation'
import { useTopicValue } from './useTopicValue'

const props = defineProps<{ widget: DashboardWidget }>()
const simStore = useSimulationStore()
const { live, payload } = useTopicValue(() => props.widget.topic)

const onPayload = computed(() => props.widget.onPayload ?? 'ON')
const offPayload = computed(() => props.widget.offPayload ?? 'OFF')
const publishTopic = computed(() => (props.widget.publishTopic || props.widget.topic).trim())

/** Last state we sent; used until a message on the state topic says otherwise. */
const localState = ref(false)
const topicState = computed(() =>
  switchStateFromPayload(payload.value, onPayload.value, offPayload.value),
)
const isOn = computed(() => topicState.value ?? localState.value)

watch(live, (next) => {
  if (!next) localState.value = false
})

async function toggle() {
  if (!live.value || !publishTopic.value) return
  const next = !isOn.value
  localState.value = next
  await simStore.mqttPublish(
    publishTopic.value,
    next ? onPayload.value : offPayload.value,
    0,
    false,
  )
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col items-center justify-center gap-1.5 px-2">
    <button
      type="button"
      role="switch"
      data-testid="dashboard-switch"
      :aria-checked="live ? isOn : false"
      :aria-label="widget.title || 'Switch'"
      :disabled="!live || !publishTopic"
      :class="[
        'relative inline-flex h-7 w-13 shrink-0 items-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        live && isOn ? 'border-brand bg-brand' : 'border-cirku-border bg-cirku-subtle',
      ]"
      @pointerdown.stop
      @click.stop="void toggle()"
    >
      <span
        :class="[
          'inline-block size-5 rounded-full bg-white shadow-sm transition-transform',
          live && isOn ? 'translate-x-7' : 'translate-x-1',
        ]"
      />
    </button>
    <span class="font-mono text-[11px] font-semibold text-cirku-text">
      {{ live ? (isOn ? onPayload : offPayload) : '—' }}
    </span>
    <span class="max-w-full truncate font-mono text-[10px] text-cirku-muted">
      {{ publishTopic || 'No topic set' }}
    </span>
  </div>
</template>
