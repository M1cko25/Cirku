<script setup lang="ts">
import { computed } from 'vue'
import { CirkuViewport, type SceneCameraPose, type ViewportPartItem } from '@cirku/scene'
import ViewportCameraBar from '@/components/scene/ViewportCameraBar.vue'
import ViewportHintBar from '@/components/scene/ViewportHintBar.vue'
import ViewportToolbar from '@/components/scene/ViewportToolbar.vue'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const editorStore = useEditorStore()

const viewportParts = computed<ViewportPartItem[]>(() =>
  projectStore.project.parts.map((part) => ({
    id: part.id,
    partId: part.partId,
    name: part.name,
    position: part.transform.position,
    rotation: part.transform.rotation,
    scale: part.transform.scale,
    visible: !editorStore.isPartHidden(part.id),
  })),
)

const countsLabel = computed(() => {
  const partCount = projectStore.project.parts.length
  const wireCount = projectStore.project.wires.length
  const partsText = `${partCount} ${partCount === 1 ? 'part' : 'parts'}`
  const wiresText = `${wireCount} ${wireCount === 1 ? 'wire' : 'wires'}`
  return `${partsText} · ${wiresText}`
})

function onCameraChange(pose: SceneCameraPose) {
  projectStore.setCamera(pose)
}
</script>

<template>
  <div class="relative min-h-0 flex-1 overflow-hidden bg-cirku-viewport">
    <CirkuViewport
      :camera="projectStore.project.scene.camera"
      :camera-request="editorStore.cameraRequest"
      :parts="viewportParts"
      :selected-part-id="editorStore.selectedPartId"
      @camera-change="onCameraChange"
      @camera-move-start="editorStore.dismissCameraHint()"
      @select-part="editorStore.selectPart"
      @fps="editorStore.setFps"
    />

    <!-- Top-right camera presets + fullscreen -->
    <div class="pointer-events-none absolute top-3 right-3 z-10">
      <ViewportCameraBar />
    </div>

    <!-- Bottom-left counts chip -->
    <div
      class="pointer-events-none absolute bottom-3 left-3 z-10 rounded-lg border border-cirku-border bg-cirku-panel/95 px-2.5 py-1 text-xs font-medium text-cirku-muted shadow-sm backdrop-blur-xs select-none"
    >
      {{ countsLabel }}
    </div>

    <!-- Bottom-centre hint + floating toolbar -->
    <div
      class="pointer-events-none absolute right-0 bottom-3 left-0 z-10 flex flex-col items-center gap-2"
    >
      <ViewportHintBar />
      <ViewportToolbar />
    </div>
  </div>
</template>
