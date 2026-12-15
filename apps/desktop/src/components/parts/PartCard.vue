<script setup lang="ts">
import type { CatalogPartItem } from '@/types/parts'

defineProps<{
  part: CatalogPartItem
}>()
</script>

<template>
  <article
    class="group flex flex-col rounded-lg border border-cirku-border bg-cirku-panel p-1.5 transition-colors hover:border-cirku-border-strong"
    :title="part.name"
  >
    <div
      class="flex h-17 w-full items-center justify-center overflow-hidden rounded-md bg-cirku-subtle p-1.5"
    >
      <img
        v-if="part.thumbnailUrl"
        :src="part.thumbnailUrl"
        :alt="part.name"
        loading="lazy"
        draggable="false"
        class="max-h-full max-w-full object-contain"
      />
      <span v-else class="font-mono text-[10px] text-cirku-muted">{{ part.id }}</span>
    </div>

    <div
      class="mt-1.5 line-clamp-2 min-h-[2.2em] px-0.5 text-center text-[11.5px] leading-snug font-medium text-cirku-text"
    >
      {{ part.name }}
    </div>
  </article>
</template>
