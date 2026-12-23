<script setup lang="ts">
import { computed } from 'vue'
import {
  Box,
  Cpu,
  Eye,
  EyeOff,
  Gauge,
  Home,
  Lightbulb,
  Lock,
  PanelLeftClose,
  PlugZap,
  SlidersHorizontal,
  ToggleLeft,
  Trash2,
  Unlock,
} from '@lucide/vue'
import type { PartInstance, SceneModel } from '@cirku/project-format'
import { selectModeFromModifiers } from '@cirku/scene'
import { getCatalogPart } from '@/services/partsCatalog'
import { sceneryModels } from '@/services/worldService'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import type { PartGroupKey } from '@/types/parts'

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const parts = computed(() => projectStore.project.parts)
// Files of moving objects are listed in the World panel instead.
const models = computed(() => sceneryModels(projectStore.project))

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

function onPartRowClick(id: string, event: MouseEvent) {
  const mode = selectModeFromModifiers(event)
  if (mode === 'replace') editorStore.selectPart(id)
  else editorStore.updatePartSelection([id], mode)
}

function focusPart(part: PartInstance) {
  editorStore.selectPart(part.id)
  editorStore.requestCameraFocus([...part.transform.position])
}

function focusModel(model: SceneModel) {
  editorStore.selectModel(model.id)
  editorStore.requestCameraFocus([...model.transform.position])
}

function toggleModelLock(model: SceneModel) {
  if (simStore.isEditingLocked) return
  projectStore.run('update_model', { id: model.id, locked: !model.locked })
}

function toggleModelVisible(model: SceneModel) {
  projectStore.run('update_model', { id: model.id, visible: !model.visible })
}

function deleteModel(model: SceneModel) {
  if (simStore.isEditingLocked) return
  projectStore.run('remove_model', { id: model.id })
  if (editorStore.selectedModelId === model.id) {
    editorStore.selectModel(null)
  }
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
    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-2.5">
      <!-- Imported 3D Models section (World and Custom Parts v1 C) -->
      <section v-if="models.length > 0" class="space-y-1.5" aria-label="Imported models">
        <div class="flex items-center justify-between px-1">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
            Models
          </h3>
          <span class="text-[10px] text-cirku-muted">{{ models.length }}</span>
        </div>

        <ul class="space-y-0.5" role="listbox" aria-label="Models">
          <li v-for="model in models" :key="model.id">
            <div
              role="option"
              :aria-selected="editorStore.selectedModelId === model.id"
              :class="[
                'group flex cursor-pointer items-center gap-1.5 rounded-md px-2 py-1.5 text-xs transition-colors',
                editorStore.selectedModelId === model.id
                  ? 'bg-brand-subtle font-medium text-brand'
                  : 'text-cirku-text hover:bg-cirku-subtle',
                !model.visible && 'opacity-50',
              ]"
              @click="editorStore.selectModel(model.id)"
              @dblclick="focusModel(model)"
              @contextmenu.prevent="
                !simStore.isEditingLocked && editorStore.openModelSetup(model.id)
              "
            >
              <Home v-if="model.role === 'room'" class="size-3.5 shrink-0 opacity-80" />
              <Box v-else class="size-3.5 shrink-0 opacity-80" />
              <span class="min-w-0 flex-1 truncate">{{ model.name }}</span>

              <button
                type="button"
                title="Set up model…"
                :disabled="simStore.isEditingLocked"
                :aria-label="`Set up ${model.name}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-panel hover:text-cirku-text disabled:opacity-40"
                @click.stop="editorStore.openModelSetup(model.id)"
              >
                <SlidersHorizontal class="size-3" />
              </button>

              <button
                type="button"
                :title="model.locked ? 'Unlock model' : 'Lock model'"
                :disabled="simStore.isEditingLocked"
                :aria-label="model.locked ? `Unlock ${model.name}` : `Lock ${model.name}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-panel hover:text-cirku-text disabled:opacity-40"
                @click.stop="toggleModelLock(model)"
              >
                <Lock v-if="model.locked" class="size-3 text-brand" />
                <Unlock v-else class="size-3" />
              </button>

              <button
                type="button"
                :aria-label="model.visible ? `Hide ${model.name}` : `Show ${model.name}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-panel hover:text-cirku-text"
                @click.stop="toggleModelVisible(model)"
              >
                <EyeOff v-if="!model.visible" class="size-3" />
                <Eye v-else class="size-3" />
              </button>

              <button
                type="button"
                :disabled="simStore.isEditingLocked"
                :aria-label="`Delete ${model.name}`"
                class="inline-flex size-5 shrink-0 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-red-50 hover:text-status-error disabled:opacity-40"
                @click.stop="deleteModel(model)"
              >
                <Trash2 class="size-3" />
              </button>
            </div>
          </li>
        </ul>
      </section>

      <!-- Placed parts -->
      <section class="space-y-1.5" aria-label="Placed parts section">
        <div v-if="models.length > 0" class="flex items-center justify-between px-1">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Parts</h3>
          <span class="text-[10px] text-cirku-muted">{{ parts.length }}</span>
        </div>

        <div
          v-if="parts.length === 0 && models.length === 0"
          class="rounded-lg border border-dashed border-cirku-border bg-cirku-subtle/60 px-3.5 py-6 text-center text-xs leading-relaxed text-cirku-muted"
        >
          Nothing placed yet. Drag a part from Parts into the scene, or import a 3D model from File
          → Import model….
        </div>

        <ul
          v-else-if="parts.length > 0"
          class="space-y-0.5"
          role="listbox"
          aria-label="Placed parts"
        >
          <li v-for="part in parts" :key="part.id">
            <div
              role="option"
              :aria-selected="editorStore.isPartSelected(part.id)"
              :class="[
                'group flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors',
                editorStore.isPartSelected(part.id)
                  ? 'bg-brand-subtle font-medium text-brand'
                  : 'text-cirku-text hover:bg-cirku-subtle',
                editorStore.isPartHidden(part.id) && 'opacity-50',
              ]"
              @click="onPartRowClick(part.id, $event)"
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
      </section>
    </div>
  </aside>
</template>
