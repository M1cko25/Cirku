<script setup lang="ts">
import { computed } from 'vue'
import { formatDbm, signalBars } from '@/services/networkFormat'

const props = defineProps<{
  rssiDbm: number | null
  /** Show the "-58 dBm" text next to the bars. */
  showDbm?: boolean
}>()

const bars = computed(() => signalBars(props.rssiDbm))
const label = computed(() =>
  props.rssiDbm === null ? 'No signal' : `Signal ${bars.value} of 4, ${formatDbm(props.rssiDbm)}`,
)
</script>

<template>
  <span class="inline-flex items-center gap-1.5" :title="label">
    <span role="img" :aria-label="label" class="flex h-3 items-end gap-px">
      <span
        v-for="i in 4"
        :key="i"
        :class="[
          'w-0.75 rounded-[1px]',
          i <= bars ? 'bg-cirku-text' : 'bg-cirku-border-strong',
          ['h-1', 'h-1.5', 'h-2.25', 'h-3'][i - 1],
        ]"
      />
    </span>
    <span v-if="showDbm" class="font-mono text-[10.5px] text-cirku-muted">{{
      formatDbm(rssiDbm)
    }}</span>
  </span>
</template>
