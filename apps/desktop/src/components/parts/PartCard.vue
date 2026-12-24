<script setup lang="ts">
import { computed } from 'vue'
import {
  Check,
  ChevronDown,
  Cloud,
  CloudUpload,
  Copy,
  Download,
  Globe,
  Link,
  Lock,
  Pencil,
  Store,
  Trash2,
} from '@lucide/vue'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { PART_VISIBILITY_OPTIONS, type PartVisibility } from '@/services/cloud/cloudPartsService'
import type { CatalogPartItem } from '@/types/parts'

export type CustomPartAction = 'edit' | 'duplicate' | 'export' | 'publish' | 'delete'

const props = defineProps<{
  part: CatalogPartItem
  dragging?: boolean
  disabled?: boolean
  /** Custom parts only (step 4.9): cloud visibility, upload progress 0..1. */
  visibility?: PartVisibility | null
  uploadProgress?: number | null
  /** Edited since its upload (ADR-040): "Changed" badge and "Upload new version". */
  changed?: boolean
  /** The marketplace is on: offer "Publish to marketplace…". */
  canPublish?: boolean
}>()

const emit = defineEmits<{
  dragStart: [partId: string, event: PointerEvent]
  quickPlace: [partId: string]
  customAction: [action: CustomPartAction, partId: string]
  setVisibility: [partId: string, visibility: PartVisibility]
  uploadNewVersion: [partId: string]
}>()

const visibilityLabel = computed(
  () => PART_VISIBILITY_OPTIONS.find((o) => o.value === props.visibility)?.label ?? 'Only me',
)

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

        <!-- Cloud visibility (Accounts and Cloud v1, section D) -->
        <div
          v-if="part.custom && visibility"
          class="mt-1"
          @pointerdown.stop
          @dblclick.stop
          @keydown.enter.stop
        >
          <div
            v-if="uploadProgress !== null && uploadProgress !== undefined"
            class="h-5.5 px-0.5 pt-1"
            role="progressbar"
            :aria-valuenow="Math.round(uploadProgress * 100)"
            aria-valuemin="0"
            aria-valuemax="100"
            :aria-label="`Uploading ${part.displayName}`"
          >
            <div class="h-1.5 w-full overflow-hidden rounded-full bg-cirku-subtle">
              <div
                class="h-full rounded-full bg-brand transition-all duration-150"
                :style="{ width: `${Math.max(4, uploadProgress * 100)}%` }"
              />
            </div>
          </div>
          <div v-else class="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <button
                  type="button"
                  data-testid="part-visibility"
                  :title="visibilityLabel"
                  :aria-label="`Visibility of ${part.displayName}: ${visibilityLabel}${changed ? ', changed since upload' : ''}`"
                  class="flex h-5.5 min-w-0 flex-1 items-center justify-center gap-1 rounded px-1 text-[10px] text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
                >
                  <Lock v-if="visibility === 'only-me'" class="size-3 shrink-0" />
                  <Cloud v-else-if="visibility === 'private'" class="size-3 shrink-0" />
                  <Link v-else-if="visibility === 'unlisted'" class="size-3 shrink-0" />
                  <Globe v-else class="size-3 shrink-0" />
                  <!-- Narrow card: with the badge, the label lives in the tooltip and aria-label. -->
                  <span v-if="!changed" class="truncate">{{ visibilityLabel }}</span>
                  <ChevronDown class="size-2.5 shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" class="w-56">
                <template v-if="changed">
                  <DropdownMenuItem
                    data-testid="part-upload-new-version"
                    @select="emit('uploadNewVersion', part.id)"
                  >
                    <CloudUpload class="size-3.5 shrink-0 text-brand" />
                    <span class="flex flex-col">
                      <span class="text-[12px]">Upload new version</span>
                      <span class="text-[10px] text-cirku-muted">Replace the cloud copy</span>
                    </span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </template>
                <DropdownMenuItem
                  v-for="option in PART_VISIBILITY_OPTIONS"
                  :key="option.value"
                  @select="emit('setVisibility', part.id, option.value)"
                >
                  <Check
                    :class="[
                      'size-3.5 shrink-0',
                      option.value === visibility ? 'text-brand' : 'invisible',
                    ]"
                  />
                  <span class="flex flex-col">
                    <span class="text-[12px]">{{ option.label }}</span>
                    <span class="text-[10px] text-cirku-muted">{{ option.hint }}</span>
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <span
              v-if="changed"
              data-testid="part-changed"
              title="Edited since it was uploaded"
              class="shrink-0 rounded bg-status-warn px-1 py-px text-[9px] leading-tight font-semibold text-white"
            >
              Changed
            </span>
          </div>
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
      <ContextMenuItem v-if="canPublish" @select="emit('customAction', 'publish', part.id)">
        <Store class="size-3.5 text-cirku-muted" /> Publish to marketplace…
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem variant="destructive" @select="emit('customAction', 'delete', part.id)">
        <Trash2 class="size-3.5" /> Delete
      </ContextMenuItem>
    </ContextMenuContent>
  </ContextMenu>
</template>
