<script setup lang="ts">
import { Trash2 } from '@lucide/vue'
import type { DashboardWidget } from '@cirku/project-format'
import GaugeWidget from './GaugeWidget.vue'
import LineChartWidget from './LineChartWidget.vue'
import SwitchWidget from './SwitchWidget.vue'
import ValueTileWidget from './ValueTileWidget.vue'

defineProps<{ widget: DashboardWidget; selected: boolean; locked: boolean }>()
const emit = defineEmits<{
  'move-start': [event: PointerEvent]
  'resize-start': [event: PointerEvent]
  remove: []
}>()
</script>

<template>
  <div
    :data-widget-id="widget.id"
    :class="[
      'relative flex h-full min-h-0 flex-col overflow-hidden rounded-lg border bg-cirku-panel shadow-xs transition-colors',
      selected ? 'border-brand ring-2 ring-brand/20' : 'border-cirku-border',
      locked ? '' : 'cursor-grab active:cursor-grabbing',
    ]"
    @pointerdown="emit('move-start', $event)"
  >
    <div class="flex h-7 shrink-0 items-center justify-between gap-1 px-2.5">
      <span class="truncate text-xs font-medium text-cirku-text">
        {{ widget.title || 'Untitled' }}
      </span>
      <button
        v-if="selected && !locked"
        type="button"
        aria-label="Delete widget"
        class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-status-error/10 hover:text-status-error"
        @pointerdown.stop
        @click.stop="emit('remove')"
      >
        <Trash2 class="size-3" />
      </button>
    </div>
    <div class="min-h-0 flex-1">
      <GaugeWidget v-if="widget.type === 'gauge'" :widget="widget" />
      <LineChartWidget v-else-if="widget.type === 'line_chart'" :widget="widget" />
      <SwitchWidget v-else-if="widget.type === 'switch'" :widget="widget" />
      <ValueTileWidget v-else :widget="widget" />
    </div>
    <div
      v-if="!locked"
      aria-label="Resize widget"
      class="absolute right-1 bottom-1 size-3 cursor-se-resize rounded-sm border-r-2 border-b-2 border-cirku-muted/60 hover:border-brand"
      @pointerdown.stop="emit('resize-start', $event)"
    />
  </div>
</template>
