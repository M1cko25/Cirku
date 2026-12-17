<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, Power, Zap } from '@lucide/vue'
import type { RouterRow } from '@/composables/useNetworkView'
import { formatMmSs, parseMmSs } from '@/services/networkFormat'
import { useSimulationStore } from '@/stores/simulation'

const props = defineProps<{ router: RouterRow }>()

const simStore = useSimulationStore()

const open = ref(false)
const nowSeconds = ref('10')
const atTime = ref('00:30')
const atSeconds = ref('10')
const error = ref<string | null>(null)

/** Off with no end: turned off until someone turns it back on. */
const offIndefinitely = computed(
  () => props.router.live && !props.router.enabled && !props.router.outage?.active,
)

const outageText = computed(() => {
  const o = props.router.outage
  if (o?.active) return `Off until ${formatMmSs(o.endNs)}`
  if (offIndefinitely.value) return 'Off until turned back on'
  if (o) {
    const durSec = Number((o.endNs - o.startNs) / 1_000_000_000n)
    return `Outage at ${formatMmSs(o.startNs)} for ${durSec} s`
  }
  return null
})

const isOff = computed(() => Boolean(props.router.outage?.active) || offIndefinitely.value)

function parseSeconds(raw: string): number | null {
  const n = Number(raw.trim())
  return Number.isFinite(n) && n > 0 ? n : null
}

async function turnOffNow() {
  const sec = parseSeconds(nowSeconds.value)
  if (sec === null) {
    error.value = 'Enter seconds above 0'
    return
  }
  error.value = null
  await simStore.scheduleRouterOutage(props.router.id, null, sec)
  open.value = false
}

async function turnOffUntilBackOn() {
  error.value = null
  await simStore.setRouterEnabled(props.router.id, false)
  open.value = false
}

async function scheduleAt() {
  const start = parseMmSs(atTime.value)
  const sec = parseSeconds(atSeconds.value)
  if (start === null) {
    error.value = 'Enter a time like 00:30'
    return
  }
  if (sec === null) {
    error.value = 'Enter seconds above 0'
    return
  }
  error.value = null
  await simStore.scheduleRouterOutage(props.router.id, start, sec)
  open.value = false
}

async function turnBackOn() {
  await simStore.setRouterEnabled(props.router.id, true)
}

const inputClass =
  'h-6.5 rounded border border-cirku-border bg-cirku-panel px-1.5 text-right font-mono text-[11px] text-cirku-text focus:border-brand focus:outline-none'
const actionClass =
  'inline-flex h-6.5 shrink-0 items-center rounded-md border border-cirku-border bg-cirku-panel px-2 text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle'
</script>

<template>
  <div class="space-y-1.5">
    <div class="flex items-center gap-1.5">
      <span
        v-if="outageText"
        data-testid="outage-state"
        :class="[
          'min-w-0 flex-1 truncate text-[10.5px] font-medium',
          isOff ? 'text-status-error' : 'text-status-warn',
        ]"
      >
        {{ outageText }}
      </span>
      <span v-else class="flex-1" />
      <button
        v-if="outageText"
        type="button"
        :aria-label="isOff ? `Turn ${router.ssid} back on` : `Cancel outage for ${router.ssid}`"
        :class="actionClass"
        @click="turnBackOn"
      >
        <Power class="mr-1 size-3" aria-hidden="true" />
        {{ isOff ? 'Turn back on' : 'Cancel' }}
      </button>
      <button
        type="button"
        :disabled="!simStore.isLive"
        :aria-expanded="open"
        :aria-label="`Outage for ${router.ssid}`"
        :title="simStore.isLive ? 'Router outage' : 'Run the simulation to use outages'"
        :class="[actionClass, 'disabled:cursor-not-allowed disabled:opacity-45']"
        @click="open = !open"
      >
        <Zap class="mr-1 size-3 text-status-warn" aria-hidden="true" />
        Outage
        <ChevronDown class="ml-0.5 size-3 text-cirku-muted" aria-hidden="true" />
      </button>
    </div>

    <div
      v-if="open && simStore.isLive"
      role="group"
      :aria-label="`Outage options for ${router.ssid}`"
      class="space-y-2 rounded-md border border-cirku-border bg-cirku-subtle/50 p-2 text-[11px] text-cirku-text"
    >
      <div class="space-y-1">
        <div class="flex items-center gap-1.5">
          <span class="flex-1">Turn off now for</span>
          <input
            v-model="nowSeconds"
            type="text"
            inputmode="decimal"
            aria-label="Outage length in seconds"
            :class="[inputClass, 'w-12']"
          />
          <span class="text-cirku-muted">s</span>
          <button type="button" :class="actionClass" @click="turnOffNow">Turn off now</button>
        </div>
        <button
          type="button"
          class="text-[10.5px] font-medium text-brand hover:underline"
          @click="turnOffUntilBackOn"
        >
          Or turn off until turned back on
        </button>
      </div>

      <div class="flex items-center gap-1.5 border-t border-cirku-border/70 pt-2">
        <span>At</span>
        <input
          v-model="atTime"
          type="text"
          aria-label="Outage start time (mm:ss)"
          placeholder="00:30"
          :class="[inputClass, 'w-13']"
        />
        <span>for</span>
        <input
          v-model="atSeconds"
          type="text"
          inputmode="decimal"
          aria-label="Scheduled outage length in seconds"
          :class="[inputClass, 'w-10']"
        />
        <span class="flex-1 text-cirku-muted">s</span>
        <button type="button" :class="actionClass" @click="scheduleAt">Schedule</button>
      </div>

      <p v-if="error" role="alert" class="text-[10.5px] font-medium text-status-error">
        {{ error }}
      </p>
    </div>
  </div>
</template>
