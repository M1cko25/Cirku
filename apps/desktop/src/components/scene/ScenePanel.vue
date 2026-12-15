<script setup lang="ts">
import { computed } from 'vue'
import {
  Box,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  Lightbulb,
  PanelLeftClose,
  PlugZap,
  ToggleLeft,
} from '@lucide/vue'
import type { PartInstance } from '@cirku/project-format'
import { getCatalogPart } from '@/services/partsCatalog'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import type { PartGroupKey } from '@/types/parts'

const projectStore = useProjectStore()
const editorStore = useEditorStore()

const parts = computed(() => projectStore.project.parts)

function iconForPart(part: PartInstance) {
  const group: PartGroupKey = getCatalogPart(part.partId)?.group ?? 'other'
  switch (group) {
    case 'boards':
      return Cpu
    case 'sensors':
      return Gauge
    case 'output':
      return Lightbulb
    case 'input':
      return ToggleLeft
    case 'power':
      return PlugZap
    default:
      return Box
  }
}

function focusPart(part: PartInstance) {
  editorStore.selectPart(part.id)
  editorStore.requestCameraFocus([...part.transform.position])
}
</script>

<template>
  <aside
    aria-label="Scene hierarchy"
    class="flex h-full min-h-0 flex-col bg-cirku-panel select-none"
  >
    <!-- Header -->
    <div class="flex shrink-0 items-center justify-between border-b border-cirku-border px-3 py-3">
      <div class="flex items-baseline gap-2">
        <h2 class="text-[14px] font-semibold text-cirku-text">Scene</h2>
        <span class="text-[11px] text-cirku-muted">
          {{ parts.length }} {{ parts.length === 1 ? 'part' : 'parts' }}
        </span>
      </div>
      <button
        type="button"
        aria-label="Collapse left panel"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.setLeftCollapsed(true)"
      >
        <PanelLeftClose class="size-3.5" />
      </button>
    </div>

    <!-- Body -->
    <div class="min-h-0 flex-1 overflow-y-auto p-2.5">
      <div
        v-if="parts.length === 0"
        class="rounded-lg border border-dashed border-cirku-border bg-cirku-subtle/60 px-3.5 py-6 text-center text-xs leading-relaxed text-cirku-muted"
      >
        Nothing placed yet. Drag a part from Parts into the scene.
      </div>

      <ul v-else class="space-y-0.5" role="listbox" aria-label="Placed parts">
        <li v-for="part in parts" :key="part.id">
          <div
            role="option"
            :aria-selected="editorStore.selectedPartId === part.id"
            :class="[
              'group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors',
              editorStore.selectedPartId === part.id
                ? 'bg-brand-subtle font-medium text-brand'
                : 'text-cirku-text hover:bg-cirku-subtle',
              editorStore.isPartHidden(part.id) && 'opacity-50',
            ]"
            @click="editorStore.selectPart(part.id)"
            @dblclick="focusPart(part)"
          >
            <component :is="iconForPart(part)" class="size-3.5 shrink-0 opacity-80" />
            <span class="min-w-0 flex-1 truncate">{{ part.name }}</span>
            <button
              type="button"
              :aria-label="
                editorStore.isPartHidden(part.id) ? `Show ${part.name}` : `Hide ${part.name}`
              "
              class="inline-flex size-6 shrink-0 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-panel hover:text-cirku-text"
              @click.stop="editorStore.togglePartVisibility(part.id)"
            >
              <EyeOff v-if="editorStore.isPartHidden(part.id)" class="size-3.5" />
              <Eye v-else class="size-3.5" />
            </button>
          </div>
        </li>
      </ul>
    </div>
  </aside>
</template>
