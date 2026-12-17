<script setup lang="ts">
import { computed } from 'vue'
import type { DashboardWidget } from '@cirku/project-format'
import { chartPoints, chartPolyline, chartRange, formatNumber } from '@/services/dashboard'
import { useTopicValue } from './useTopicValue'

const props = defineProps<{ widget: DashboardWidget }>()
const { history, nowSec } = useTopicValue(() => props.widget.topic)

const W = 300
const H = 100
const windowSec = computed(() => props.widget.windowSec ?? 60)
const points = computed(() =>
  chartPoints(history.value, props.widget.field, nowSec.value, windowSec.value),
)
const range = computed(() => chartRange(points.value))
const polyline = computed(() =>
  chartPolyline(points.value, nowSec.value, windowSec.value, W, H, range.value),
)
const latest = computed(() => points.value.at(-1)?.v ?? null)
</script>

<template>
  <div class="flex h-full min-h-0 flex-col gap-1 px-2 pb-1.5">
    <div class="flex items-baseline justify-between gap-2 font-mono text-[10px] text-cirku-muted">
      <span class="truncate">{{ widget.topic || 'No topic set' }}</span>
      <span class="shrink-0">
        <span data-testid="widget-value" class="text-xs font-semibold text-cirku-text">
          {{ latest === null ? '—' : formatNumber(latest) }}
        </span>
        <span v-if="widget.unit && latest !== null"> {{ widget.unit }}</span>
      </span>
    </div>
    <div class="relative min-h-0 flex-1">
      <svg
        :viewBox="`0 0 ${W} ${H}`"
        preserveAspectRatio="none"
        class="absolute inset-0 h-full w-full overflow-visible rounded bg-cirku-subtle/50"
        aria-hidden="true"
      >
        <line
          v-for="i in 3"
          :key="i"
          x1="0"
          :x2="W"
          :y1="(H / 4) * i"
          :y2="(H / 4) * i"
          stroke="currentColor"
          stroke-dasharray="3 3"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
          class="text-cirku-border"
        />
        <polyline
          v-if="points.length > 0"
          data-testid="chart-line"
          :points="polyline"
          fill="none"
          stroke="#e0501f"
          stroke-width="1.8"
          stroke-linejoin="round"
          stroke-linecap="round"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <span
        v-if="points.length > 0"
        class="pointer-events-none absolute top-0.5 left-1 font-mono text-[9px] text-cirku-muted"
      >
        {{ formatNumber(range.max) }}
      </span>
      <span
        v-if="points.length > 0"
        class="pointer-events-none absolute bottom-0.5 left-1 font-mono text-[9px] text-cirku-muted"
      >
        {{ formatNumber(range.min) }}
      </span>
      <span
        v-else
        class="absolute inset-0 flex items-center justify-center text-[11px] text-cirku-muted"
      >
        —
      </span>
    </div>
    <div class="text-right font-mono text-[9px] text-cirku-muted">last {{ windowSec }} s</div>
  </div>
</template>
