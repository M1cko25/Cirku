<script setup lang="ts">
import { watch } from 'vue'
import { PanelRightOpen } from '@lucide/vue'
import InspectorPanel from '@/components/inspector/InspectorPanel.vue'
import BottomPanel from '@/components/layout/BottomPanel.vue'
import DiagnosticsDialog from '@/components/layout/DiagnosticsDialog.vue'
import LeftRail from '@/components/layout/LeftRail.vue'
import ProjectFileDialogs from '@/components/layout/ProjectFileDialogs.vue'
import ResizeHandle from '@/components/layout/ResizeHandle.vue'
import StatusBar from '@/components/layout/StatusBar.vue'
import TopBar from '@/components/layout/TopBar.vue'
import PartsPanel from '@/components/parts/PartsPanel.vue'
import ScenePanel from '@/components/scene/ScenePanel.vue'
import ViewportContainer from '@/components/scene/ViewportContainer.vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useEditorShortcuts } from '@/composables/useEditorShortcuts'
import { useProjectFileSession } from '@/composables/useProjectFileSession'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const editorStore = useEditorStore()

useEditorShortcuts()
useProjectFileSession()

// Clear selection and stale problems if parts or wires were removed (e.g. via undo).
watch(
  () => projectStore.project.parts,
  (parts) => {
    const activeIds = new Set(parts.map((part) => part.id))
    if (editorStore.selectedPartId && !activeIds.has(editorStore.selectedPartId)) {
      editorStore.selectPart(null)
    }
    editorStore.pruneProblemsForParts(activeIds)
  },
)

watch(
  () => projectStore.project.wires,
  (wires) => {
    const activeIds = new Set(wires.map((w) => w.id))
    if (editorStore.selectedWireId && !activeIds.has(editorStore.selectedWireId)) {
      editorStore.selectWire(null)
    }
  },
)
</script>

<template>
  <TooltipProvider :delay-duration="250">
    <div class="flex h-full w-full flex-col overflow-hidden bg-cirku-app text-cirku-text">
      <TopBar />

      <div class="flex min-h-0 flex-1 overflow-hidden">
        <!-- Left icon rail -->
        <LeftRail v-if="!editorStore.fullscreen" />

        <!-- Left panel (Parts or Scene) -->
        <template v-if="!editorStore.fullscreen && !editorStore.leftCollapsed">
          <div
            class="flex h-full shrink-0 flex-col overflow-hidden"
            :style="{ width: `${editorStore.leftWidth}px` }"
          >
            <PartsPanel v-if="editorStore.activeLeftTab === 'parts'" />
            <ScenePanel v-else />
          </div>
          <ResizeHandle
            axis="horizontal"
            :direction="1"
            :get-size="() => editorStore.leftWidth"
            label="Resize left panel"
            @resize="editorStore.setLeftWidth"
          />
        </template>

        <!-- Center: 3D viewport + collapsible bottom panel -->
        <main class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <ViewportContainer />
          <BottomPanel v-if="!editorStore.fullscreen" />
        </main>

        <!-- Right Inspector (collapsible + resizable) -->
        <template v-if="!editorStore.fullscreen && !editorStore.rightCollapsed">
          <ResizeHandle
            axis="horizontal"
            :direction="-1"
            :get-size="() => editorStore.rightWidth"
            label="Resize inspector"
            @resize="editorStore.setRightWidth"
          />
          <div
            class="flex h-full shrink-0 flex-col overflow-hidden"
            :style="{ width: `${editorStore.rightWidth}px` }"
          >
            <InspectorPanel />
          </div>
        </template>

        <div
          v-else-if="!editorStore.fullscreen && editorStore.rightCollapsed"
          class="flex w-8 shrink-0 flex-col items-center border-l border-cirku-border bg-cirku-panel py-2.5"
        >
          <button
            type="button"
            aria-label="Expand inspector"
            class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
            @click="editorStore.setRightCollapsed(false)"
          >
            <PanelRightOpen class="size-3.5" />
          </button>
        </div>
      </div>

      <StatusBar />
      <DiagnosticsDialog />
      <ProjectFileDialogs />
    </div>
  </TooltipProvider>
</template>
