<script setup lang="ts">
import { computed } from 'vue'
import { buildSparklineSvgPoints } from '@/services/worldService'

const props = withDefaults(
  defineProps<{
    values: readonly number[]
    min: number
    max: number
    stroke?: string
    width?: number
    height?: number
    active?: boolean
  }>(),
  {
    stroke: '#e0501f',
    width: 72,
    height: 20,
    active: false,
  },
)

const polylinePoints = computed(() =>
  buildSparklineSvgPoints(props.values, props.width, props.height, props.min, props.max),
)
</script>

<template>
  <svg
    :width="width"
    :height="height"
    :viewBox="`0 0 ${width} ${height}`"
    class="shrink-0 overflow-visible rounded bg-cirku-subtle/70"
    aria-hidden="true"
  >
    <line
      x1="0"
      :y1="height / 2"
      :x2="width"
      :y2="height / 2"
      stroke="currentColor"
      stroke-dasharray="2 2"
      stroke-width="0.75"
      class="text-cirku-border-strong/70"
    />
    <polyline
      v-if="active && polylinePoints"
      :points="polylinePoints"
      fill="none"
      :stroke="stroke"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>
</template>
