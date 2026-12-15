<script setup lang="ts">
import type { CatalogPartItem } from '@/types/parts'

const props = defineProps<{
  part: CatalogPartItem
  dragging?: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  dragStart: [partId: string, event: PointerEvent]
  quickPlace: [partId: string]
}>()

function onPointerDown(event: PointerEvent) {
  if (props.disabled) return
  emit('dragStart', props.part.id, event)
}

function onQuickPlace() {
  if (props.disabled) return
  emit('quickPlace', props.part.id)
}
</script>

<template>
  <article
    role="button"
    :tabindex="disabled ? -1 : 0"
    :aria-disabled="disabled"
    :aria-label="`Place ${part.displayName}`"
    :class="[
      'group flex flex-col rounded-lg border bg-cirku-panel p-1.5 transition-colors focus:outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30',
      disabled
        ? 'cursor-not-allowed border-cirku-border opacity-55'
        : dragging
          ? 'cursor-grabbing border-brand bg-brand-subtle/30 ring-2 ring-brand/25'
          : 'cursor-grab border-cirku-border hover:border-cirku-border-strong active:cursor-grabbing',
    ]"
    :title="disabled ? 'Stop the simulation to edit' : part.name"
    @pointerdown.prevent="onPointerDown"
    @dblclick="onQuickPlace"
    @keydown.enter="onQuickPlace"
  >
    <div
      class="flex h-17 w-full items-center justify-center overflow-hidden rounded-md bg-cirku-subtle p-1.5"
    >
      <img
        v-if="part.thumbnailUrl"
        :src="part.thumbnailUrl"
        :alt="part.displayName"
        loading="lazy"
        draggable="false"
        class="max-h-full max-w-full object-contain"
      />
      <span v-else class="font-mono text-[10px] text-cirku-muted">{{ part.id }}</span>
    </div>

    <div
      class="mt-1.5 line-clamp-2 min-h-[2.2em] px-0.5 text-center text-[11.5px] leading-snug font-medium text-cirku-text"
    >
      {{ part.displayName }}
    </div>
  </article>
</template>
