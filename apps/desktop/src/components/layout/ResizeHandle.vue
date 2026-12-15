<script setup lang="ts">
import { useResizablePane, type ResizeAxis } from '@/composables/useResizablePane'

const props = defineProps<{
  axis: ResizeAxis
  direction: 1 | -1
  getSize: () => number
  label: string
}>()

const emit = defineEmits<{
  resize: [nextSize: number]
}>()

const { isDragging, onPointerDown } = useResizablePane({
  axis: props.axis,
  direction: props.direction,
  getSize: () => props.getSize(),
  onResize: (nextSize) => emit('resize', nextSize),
})
</script>

<template>
  <div
    role="separator"
    :aria-label="label"
    :aria-orientation="axis === 'horizontal' ? 'vertical' : 'horizontal'"
    :class="[
      'relative z-20 shrink-0 transition-colors',
      axis === 'horizontal'
        ? 'w-1 cursor-col-resize bg-cirku-border hover:bg-brand/50'
        : 'h-1 cursor-row-resize bg-cirku-border hover:bg-brand/50',
      isDragging && 'bg-brand',
    ]"
    @pointerdown="onPointerDown"
  />
</template>
