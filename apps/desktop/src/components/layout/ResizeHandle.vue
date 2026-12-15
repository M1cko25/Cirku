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
      'group relative z-20 shrink-0 bg-cirku-border transition-colors hover:bg-brand/60',
      axis === 'horizontal'
        ? 'w-px cursor-col-resize after:absolute after:inset-y-0 after:-left-1 after:w-2.5 after:content-[\'\']'
        : 'h-px cursor-row-resize after:absolute after:inset-x-0 after:-top-1 after:h-2.5 after:content-[\'\']',
      isDragging && 'bg-brand',
    ]"
    @pointerdown="onPointerDown"
  />
</template>
