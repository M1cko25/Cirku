<script setup lang="ts">
import type { CatalogPartItem } from '@/types/parts'

defineProps<{
  part: CatalogPartItem
  dragging?: boolean
}>()

const emit = defineEmits<{
  dragStart: [partId: string, event: PointerEvent]
  quickPlace: [partId: string]
}>()
</script>

<template>
  <article
    role="button"
    tabindex="0"
    :aria-label="`Place ${part.displayName}`"
    :class="[
      'group flex cursor-grab flex-col rounded-lg border bg-cirku-panel p-1.5 transition-colors focus:outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30 active:cursor-grabbing',
      dragging
        ? 'border-brand bg-brand-subtle/30 ring-2 ring-brand/25'
        : 'border-cirku-border hover:border-cirku-border-strong',
    ]"
    :title="part.name"
    @pointerdown.prevent="emit('dragStart', part.id, $event)"
    @dblclick="emit('quickPlace', part.id)"
    @keydown.enter="emit('quickPlace', part.id)"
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
