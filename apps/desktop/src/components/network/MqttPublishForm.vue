<script setup lang="ts">
import { computed, ref } from 'vue'
import { Send } from '@lucide/vue'
import { Switch } from '@/components/ui/switch'
import { useSimulationStore } from '@/stores/simulation'

const simStore = useSimulationStore()

const topic = ref('')
const message = ref('')
const qos = ref<0 | 1>(0)
const retained = ref(false)
const result = ref<'sent' | 'failed' | null>(null)

const canPublish = computed(
  () =>
    simStore.isLive &&
    topic.value.trim().length > 0 &&
    !topic.value.includes('#') &&
    !topic.value.includes('+'),
)

async function publish() {
  if (!canPublish.value) return
  const ok = await simStore.mqttPublish(
    topic.value.trim(),
    message.value,
    qos.value,
    retained.value,
  )
  result.value = ok ? 'sent' : 'failed'
}

const inputClass =
  'h-7 w-full min-w-0 rounded-md border border-cirku-border bg-cirku-panel px-2 font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none disabled:cursor-not-allowed disabled:opacity-60'
</script>

<template>
  <form aria-label="Publish a message" class="space-y-1.5" @submit.prevent="publish">
    <input
      v-model="topic"
      type="text"
      aria-label="Topic"
      placeholder="home/test"
      :disabled="!simStore.isLive"
      :class="inputClass"
    />
    <input
      v-model="message"
      type="text"
      aria-label="Message"
      placeholder="Message"
      :disabled="!simStore.isLive"
      :class="inputClass"
    />
    <div class="flex items-center gap-2 text-[11px] text-cirku-text">
      <div role="radiogroup" aria-label="QoS" class="flex items-center gap-1">
        <span class="text-cirku-muted">QoS</span>
        <button
          v-for="level in [0, 1] as const"
          :key="level"
          type="button"
          role="radio"
          :aria-checked="qos === level"
          :disabled="!simStore.isLive"
          :class="[
            'h-6 w-6 rounded border text-[10.5px] font-medium transition-colors disabled:opacity-60',
            qos === level
              ? 'border-brand bg-brand-subtle text-brand'
              : 'border-cirku-border bg-cirku-panel text-cirku-muted hover:bg-cirku-subtle',
          ]"
          @click="qos = level"
        >
          {{ level }}
        </button>
      </div>
      <label class="flex flex-1 items-center gap-1.5">
        <Switch
          :model-value="retained"
          :disabled="!simStore.isLive"
          aria-label="Retained"
          @update:model-value="retained = Boolean($event)"
        />
        <span>Retained</span>
      </label>
      <button
        type="submit"
        :disabled="!canPublish"
        class="inline-flex h-7 items-center gap-1 rounded-md bg-brand px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Send class="size-3" aria-hidden="true" />
        Publish
      </button>
    </div>
    <p
      v-if="result"
      role="status"
      :class="[
        'text-[10.5px] font-medium',
        result === 'sent' ? 'text-status-run' : 'text-status-error',
      ]"
    >
      {{ result === 'sent' ? 'Sent' : 'Could not send' }}
    </p>
  </form>
</template>
