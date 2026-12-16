<script setup lang="ts">
import { Copy, Download, Pencil, Trash2 } from '@lucide/vue'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import type { CatalogPartItem } from '@/types/parts'

export type CustomPartAction = 'edit' | 'duplicate' | 'export' | 'delete'

const props = defineProps<{
  part: CatalogPartItem
  dragging?: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  dragStart: [partId: string, event: PointerEvent]
  quickPlace: [partId: string]
  customAction: [action: CustomPartAction, partId: string]
}>()

function onPointerDown(event: PointerEvent) {
  if (props.disabled || event.button !== 0) return
  emit('dragStart', props.part.id, event)
}

function onQuickPlace() {
  if (props.disabled) return
  emit('quickPlace', props.part.id)
}
</script>

<template>
  <ContextMenu :modal="false" :disabled="!part.custom">
    <ContextMenuTrigger as-child>
      <article
        role="button"
        :tabindex="disabled ? -1 : 0"
        :aria-disabled="disabled"
        :aria-label="`Place ${part.displayName}`"
        :class="[
          'group relative flex flex-col rounded-lg border bg-cirku-panel p-1.5 transition-colors focus:outline-none focus-visible:border-brand focus-visible:ring-2 focus-visible:ring-brand/30',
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
          class="relative flex h-17 w-full items-center justify-center overflow-hidden rounded-md bg-cirku-subtle p-1.5"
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
          <span
            v-if="part.custom?.badge"
            :class="[
              'absolute top-1 left-1 rounded px-1 py-px text-[9px] leading-tight font-semibold',
              part.custom.badge.startsWith('AI')
                ? 'bg-status-warn/90 text-white'
                : 'bg-cirku-inverse/80 text-white',
            ]"
          >
            {{ part.custom.badge }}
          </span>
        </div>

        <div
          class="mt-1.5 line-clamp-2 min-h-[2.2em] px-0.5 text-center text-[11.5px] leading-snug font-medium text-cirku-text"
        >
          {{ part.displayName }}
        </div>
      </article>
    </ContextMenuTrigger>
    <ContextMenuContent v-if="part.custom">
      <ContextMenuItem @select="emit('customAction', 'edit', part.id)">
        <Pencil class="size-3.5 text-cirku-muted" /> Edit
      </ContextMenuItem>
      <ContextMenuItem @select="emit('customAction', 'duplicate', part.id)">
        <Copy class="size-3.5 text-cirku-muted" /> Duplicate
      </ContextMenuItem>
      <ContextMenuItem @select="emit('customAction', 'export', part.id)">
        <Download class="size-3.5 text-cirku-muted" /> Export .cirkupart
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" @select="emit('customAction', 'delete', part.id)">
        <Trash2 class="size-3.5" /> Delete
      </ContextMenuItem>
    </ContextMenuContent>
  </ContextMenu>
</template>
