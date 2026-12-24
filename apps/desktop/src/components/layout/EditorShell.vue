<script setup lang="ts">
import CirkuLoader from '@/components/brand/CirkuLoader.vue'
import ProjectLoadingOverlay from '@/components/brand/ProjectLoadingOverlay.vue'
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useCameraRuntime } from '@/composables/useCameraRuntime'
import { PanelRightOpen } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import SignInDialog from '@/components/account/SignInDialog.vue'
import SignOutDialog from '@/components/account/SignOutDialog.vue'
import CloudPrompts from '@/components/cloud/CloudPrompts.vue'
import ReadOnlyBanner from '@/components/cloud/ReadOnlyBanner.vue'
import ShareDialog from '@/components/cloud/ShareDialog.vue'
import OpenFromCloudDialog from '@/components/cloud/OpenFromCloudDialog.vue'
import VersionHistoryDialog from '@/components/cloud/VersionHistoryDialog.vue'
import FirstRunTour from '@/components/onboarding/FirstRunTour.vue'
import LessonPanel from '@/components/onboarding/LessonPanel.vue'
import FeedbackDialog from '@/components/layout/FeedbackDialog.vue'
import UploadConfirmDialog from '@/components/hardware/UploadConfirmDialog.vue'
import RealNetPromptDialog from '@/components/network/RealNetPromptDialog.vue'
import NewProjectDialog from '@/components/layout/NewProjectDialog.vue'
import AssistantPanel from '@/components/assistant/AssistantPanel.vue'
import InspectorPanel from '@/components/inspector/InspectorPanel.vue'
import BottomPanel from '@/components/layout/BottomPanel.vue'
import CoreDownloadDialog from '@/components/layout/CoreDownloadDialog.vue'
import PiPackagesDialog from '@/components/layout/PiPackagesDialog.vue'
import DiagnosticsDialog from '@/components/layout/DiagnosticsDialog.vue'
import LeftRail from '@/components/layout/LeftRail.vue'
import ProjectFileDialogs from '@/components/layout/ProjectFileDialogs.vue'
import ResizeHandle from '@/components/layout/ResizeHandle.vue'
import SettingsDialog from '@/components/layout/SettingsDialog.vue'
import ConnectAiDialog from '@/components/assistant/ConnectAiDialog.vue'
import StatusBar from '@/components/layout/StatusBar.vue'
import ToastHost from '@/components/layout/ToastHost.vue'
import TopBar from '@/components/layout/TopBar.vue'
import ModelImportDialog from '@/components/models/ModelImportDialog.vue'
import ModelSetupScreen from '@/components/models/ModelSetupScreen.vue'
import PartBuilderScreen from '@/components/parts/PartBuilderScreen.vue'
import AddItemDialog from '@/components/market/AddItemDialog.vue'
import MarketPanel from '@/components/market/MarketPanel.vue'
import PublishDialog from '@/components/market/PublishDialog.vue'
import NetworkPanel from '@/components/network/NetworkPanel.vue'
import PartsPanel from '@/components/parts/PartsPanel.vue'
import ScenePanel from '@/components/scene/ScenePanel.vue'
import ViewportContainer from '@/components/scene/ViewportContainer.vue'
import WorldPanel from '@/components/world/WorldPanel.vue'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useDeepLinks } from '@/composables/useDeepLinks'
import { useEditorShortcuts } from '@/composables/useEditorShortcuts'
import { useProjectFileSession } from '@/composables/useProjectFileSession'
import { evaluateCircuitErc, formatBlockingRunMessage } from '@/services/ercService'
import { useAuthStore } from '@/stores/auth'
import { useOnboardingStore } from '@/stores/onboarding'
import { usePrivacyStore } from '@/stores/privacy'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useCompilerStore } from '@/stores/compiler'
import { useCustomPartsStore } from '@/stores/customParts'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useMarketStore } from '@/stores/market'
import { useMcpStore } from '@/stores/mcp'
import { useShareStore } from '@/stores/share'
import { useSimulationStore } from '@/stores/simulation'
import { buildOccupancyProblems } from '@/services/wireService'

const platform = usePlatform()
const projectStore = useProjectStore()
const editorStore = useEditorStore()
const compilerStore = useCompilerStore()
const simStore = useSimulationStore()
const customPartsStore = useCustomPartsStore()
const authStore = useAuthStore()
const privacyStore = usePrivacyStore()
const onboardingStore = useOnboardingStore()
const cloudSync = useCloudSyncStore()
cloudSync.init(platform)

useEditorShortcuts()
useProjectFileSession()
useCameraRuntime()
const shareStore = useShareStore()
shareStore.init(platform)
const marketStore = useMarketStore()
const mcpStore = useMcpStore()
useDeepLinks({
  open: (slug) => shareStore.openSharedLink(platform, slug),
  market: (id) => marketStore.get(platform, id),
})

onMounted(() => {
  privacyStore.install()
  onboardingStore.startIfFirstRun()
  void mcpStore.start(platform)
  void compilerStore.initToolchain(platform)
  void customPartsStore.loadLocal(platform)
  simStore.setPreRunValidator(() => {
    const erc = evaluateCircuitErc(projectStore.project.parts, projectStore.project.wires)
    editorStore.setErcProblems(erc.problems)
    const msg = formatBlockingRunMessage(erc.blockingErrors)
    if (msg) {
      editorStore.openBottomTab('problems')
      return msg
    }
    return null
  })
})

onBeforeUnmount(() => {
  simStore.setPreRunValidator(null)
  simStore.stop()
  compilerStore.dispose()
})

watch(
  () => projectStore.project.id,
  () => {
    simStore.stop()
    compilerStore.resetAllBuilds()
  },
)

// Cloud sync icon follows the open project and the signed-in user (step 4.3).
// Two sources, not one array getter: a new array every time would fire on every edit.
watch(
  [() => projectStore.project.id, () => authStore.status],
  () => {
    void cloudSync.refreshStateForOpenProject(platform)
    if (authStore.isSignedIn) {
      void cloudSync.refreshStorageUsed(platform)
      cloudSync.cleanUpStorage(platform) // throttled; ADR-039
    }
  },
  { immediate: true },
)

// Clear selection and stale problems if parts or wires were removed (e.g. via undo).
// Also prompt for on-demand ESP32 / RP2040 cores the first time those boards are placed (2.11).
const seenPartIds = new Set<string>(projectStore.project.parts.map((p) => p.id))
watch(
  () => projectStore.project.parts,
  (parts) => {
    const activeIds = new Set(parts.map((part) => part.id))
    if (editorStore.selectedPartIds.some((id) => !activeIds.has(id))) {
      editorStore.setPartSelection(
        editorStore.selectedPartIds.filter((id) => activeIds.has(id)),
        editorStore.selectedPartId,
      )
    }
    editorStore.pruneProblemsForParts(activeIds)
    for (const part of parts) {
      if (!seenPartIds.has(part.id)) {
        seenPartIds.add(part.id)
        compilerStore.checkMissingCoreForPart(part.partId)
      }
    }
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

watch(
  () => projectStore.project.environment.zones,
  (zones) => {
    const activeIds = new Set((zones ?? []).map((z) => z.id))
    if (editorStore.selectedZoneId && !activeIds.has(editorStore.selectedZoneId)) {
      editorStore.selectZone(null)
    }
  },
)

watch(
  () => projectStore.project.environment.people,
  (people) => {
    const activeIds = new Set((people ?? []).map((p) => p.id))
    if (editorStore.selectedPersonId && !activeIds.has(editorStore.selectedPersonId)) {
      editorStore.selectPerson(null)
    }
    if (editorStore.drawingPathPersonId && !activeIds.has(editorStore.drawingPathPersonId)) {
      editorStore.stopDrawingPersonPath()
    }
  },
)

watch(
  () => projectStore.project.environment.fire?.items,
  (items) => {
    const id = editorStore.selectedFireItemId
    if (id && !items?.some((i) => i.id === id)) editorStore.selectFireItem(null)
  },
)

watch(
  () => projectStore.project.environment.water,
  (water) => {
    const itemId = editorStore.selectedWaterItemId
    if (itemId && !water?.items?.some((i) => i.id === itemId)) editorStore.selectWaterItem(null)
    const hoseId = editorStore.selectedHoseId
    if (hoseId && !water?.hoses?.some((h) => h.id === hoseId)) editorStore.selectHose(null)
  },
)

watch(
  () => projectStore.project.scene.models,
  (models) => {
    const activeIds = new Set((models ?? []).map((m) => m.id))
    if (editorStore.selectedModelId && !activeIds.has(editorStore.selectedModelId)) {
      editorStore.selectModel(null)
    }
    if (editorStore.modelSetupId && !activeIds.has(editorStore.modelSetupId)) {
      editorStore.closeModelSetup()
    }
  },
)

// Keep Problems warnings in sync for legacy projects with doubled pins or breadboard holes (step 3.0).
watch(
  () => [projectStore.project.parts, projectStore.project.wires] as const,
  () => {
    editorStore.setWiringProblems(buildOccupancyProblems(projectStore.project))
  },
  { immediate: true },
)

// Live Electrical Rule Checks (2.9): keep Problems tab synced with circuit edits, including
// bench supply settings changed while running (3.11).
watch(
  () => [projectStore.project.parts, projectStore.project.wires, simStore.benchSupplyLive] as const,
  ([parts, wires, benchSupplies]) => {
    const erc = evaluateCircuitErc(parts, wires, { benchSupplies })
    editorStore.setErcProblems(erc.problems)
  },
  { immediate: true, deep: true },
)
</script>

<template>
  <TooltipProvider :delay-duration="250">
    <div class="flex h-full w-full flex-col overflow-hidden bg-cirku-app text-cirku-text">
      <TopBar />
      <ReadOnlyBanner />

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
            <ScenePanel v-else-if="editorStore.activeLeftTab === 'scene'" />
            <NetworkPanel v-else-if="editorStore.activeLeftTab === 'network'" />
            <MarketPanel
              v-else-if="editorStore.activeLeftTab === 'market' && marketStore.available"
            />
            <WorldPanel v-else />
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
        <main class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <ViewportContainer />
          <ProjectLoadingOverlay />
          <BottomPanel v-if="!editorStore.fullscreen" />
        </main>

        <!-- Right Inspector (collapsible + resizable) -->
        <template
          v-if="
            !editorStore.fullscreen && (editorStore.assistantOpen || !editorStore.rightCollapsed)
          "
        >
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
            <AssistantPanel v-if="editorStore.assistantOpen" />
            <InspectorPanel v-else />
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
      <ModelImportDialog />
      <ModelSetupScreen />
      <PartBuilderScreen />
      <SettingsDialog />
      <NewProjectDialog />
      <FeedbackDialog />
      <RealNetPromptDialog />
      <UploadConfirmDialog />
      <LessonPanel />
      <FirstRunTour />
      <ConnectAiDialog />
      <CoreDownloadDialog />
      <PiPackagesDialog />
      <SignInDialog />
      <SignOutDialog />
      <CloudPrompts />
      <ShareDialog />
      <PublishDialog />
      <AddItemDialog />
      <OpenFromCloudDialog />
      <VersionHistoryDialog />
      <ToastHost />

      <!-- First-launch AVR toolchain copy progress card (2.10, Wiring and Running v1) -->
      <div
        v-if="compilerStore.isSettingUpToolchain && compilerStore.toolchainProgress"
        role="status"
        class="fixed right-4 bottom-9 z-40 w-64 rounded-lg border border-cirku-border bg-cirku-panel p-3 shadow-lg"
      >
        <div class="flex items-center gap-2 text-xs font-medium text-cirku-text">
          <CirkuLoader :size="24" label="Setting up the compiler" />
          <span class="truncate">{{ compilerStore.toolchainProgress.message }}</span>
        </div>
        <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-cirku-subtle">
          <div
            class="h-full rounded-full bg-brand transition-all duration-150"
            :style="{ width: `${compilerStore.toolchainProgress.percent}%` }"
          />
        </div>
      </div>
    </div>
  </TooltipProvider>
</template>
