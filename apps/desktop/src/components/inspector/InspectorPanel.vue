<script setup lang="ts">
import { computed } from 'vue'
import { PanelRightClose } from '@lucide/vue'
import ModelInspector from '@/components/inspector/ModelInspector.vue'
import MultiSelectInspector from '@/components/inspector/MultiSelectInspector.vue'
import PartInspector from '@/components/inspector/PartInspector.vue'
import PlacingInspector from '@/components/inspector/PlacingInspector.vue'
import ProjectSummary from '@/components/inspector/ProjectSummary.vue'
import WireInspector from '@/components/inspector/WireInspector.vue'
import { getCatalogPart } from '@/services/partsCatalog'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const placingPart = computed(() =>
  editorStore.placing ? (getCatalogPart(editorStore.placing.partId) ?? null) : null,
)

const selectedPart = computed(
  () => projectStore.project.parts.find((p) => p.id === editorStore.selectedPartId) ?? null,
)

const selectedParts = computed(() => {
  const ids = new Set(editorStore.selectedPartIds)
  return projectStore.project.parts.filter((p) => ids.has(p.id))
})

const selectedWire = computed(
  () => projectStore.project.wires.find((w) => w.id === editorStore.selectedWireId) ?? null,
)

const selectedModel = computed(
  () =>
    (projectStore.project.scene.models ?? []).find((m) => m.id === editorStore.selectedModelId) ??
    null,
)

const panelTitle = computed(() => {
  if (placingPart.value) return 'Placing Part'
  if (selectedWire.value) return 'Wire Inspector'
  if (selectedModel.value) return 'Model Inspector'
  if (selectedParts.value.length > 1) return 'Selection'
  if (selectedPart.value) return 'Part Inspector'
  return 'Inspector'
})
</script>

<template>
  <aside aria-label="Inspector" class="flex h-full min-h-0 flex-col bg-cirku-panel select-none">
    <div
      class="flex shrink-0 items-center justify-between border-b border-cirku-border px-3.5 py-2.5"
    >
      <h2 class="text-[13px] font-semibold text-cirku-text">
        {{ panelTitle }}
      </h2>
      <button
        type="button"
        aria-label="Collapse inspector"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.setRightCollapsed(true)"
      >
        <PanelRightClose class="size-3.5" />
      </button>
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto">
      <PlacingInspector v-if="placingPart" :part="placingPart" />
      <WireInspector
        v-else-if="selectedWire"
        :wire="selectedWire"
        :locked="simStore.isEditingLocked"
      />
      <ModelInspector v-else-if="selectedModel" :model="selectedModel" />
      <MultiSelectInspector v-else-if="selectedParts.length > 1" :parts="selectedParts" />
      <PartInspector v-else-if="selectedPart" :part="selectedPart" />
      <ProjectSummary v-else />
    </div>
  </aside>
</template>
