<script setup lang="ts">
import { computed } from 'vue'
import type { Run } from './run'

const props = defineProps<{
  /** Null when the project can't run here; `blocked` then says why. */
  run: Run | null
  blocked: string
  notes: readonly string[]
}>()

const emit = defineEmits<{ play: [] }>()

const status = computed(() => props.run?.state.status ?? 'idle')
const clock = computed(() => {
  const s = Number((props.run?.state.timeNs ?? 0n) / 100_000_000n) / 10
  const minutes = String(Math.floor(s / 60)).padStart(2, '0')
  return `${minutes}:${(s % 60).toFixed(1).padStart(4, '0')}`
})
const message = computed(() => props.blocked || props.run?.state.error || '')
</script>

<template>
  <div class="runbar-wrap">
    <div class="runbar" role="group" aria-label="Simulation">
      <button
        v-if="status === 'idle' || status === 'paused'"
        type="button"
        class="button primary"
        :disabled="!run"
        data-testid="run"
        @click="emit('play')"
      >
        <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
          <path d="M2 1l9 5-9 5z" fill="currentColor" />
        </svg>
        {{ status === 'paused' ? 'Continue' : 'Run' }}
      </button>
      <button v-else-if="status === 'starting'" type="button" class="button" disabled>
        Starting…
      </button>
      <button v-else type="button" class="button" data-testid="pause" @click="run?.pause()">
        <svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true">
          <path d="M2 1h3v10H2zM7 1h3v10H7z" fill="currentColor" />
        </svg>
        Pause
      </button>
      <button
        v-if="status !== 'idle'"
        type="button"
        class="button"
        data-testid="stop"
        @click="run?.stop()"
      >
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
          <rect x="1" y="1" width="10" height="10" fill="currentColor" />
        </svg>
        Stop
      </button>
      <span v-if="status === 'running' || status === 'paused'" class="clock" data-testid="clock">
        {{ clock }}
      </span>
      <span v-if="message" class="run-message" role="status">{{ message }}</span>
    </div>
    <p v-for="note in notes" :key="note" class="run-note">{{ note }}</p>
  </div>
</template>
