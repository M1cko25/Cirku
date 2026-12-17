<script setup lang="ts">
import { computed } from 'vue'
import type { DashboardWidget } from '@cirku/project-format'
import { formatWidgetValue } from '@/services/dashboard'
import { useTopicValue } from './useTopicValue'

const props = defineProps<{ widget: DashboardWidget }>()
const { payload } = useTopicValue(() => props.widget.topic)
const text = computed(() => formatWidgetValue(payload.value, props.widget.field))
</script>

<template>
  <div class="flex h-full min-h-0 flex-col items-center justify-center gap-0.5 px-2">
    <div class="flex items-baseline gap-1 truncate">
      <span
        data-testid="widget-value"
        class="truncate font-mono text-2xl font-semibold text-cirku-text tabular-nums"
      >
        {{ text }}
      </span>
      <span v-if="widget.unit && text !== '—'" class="text-xs text-cirku-muted">
        {{ widget.unit }}
      </span>
    </div>
    <span class="max-w-full truncate font-mono text-[10px] text-cirku-muted">
      {{ widget.topic || 'No topic set' }}
    </span>
  </div>
</template>
