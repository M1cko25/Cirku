<script setup lang="ts">
import { computed, watch } from 'vue'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  FileCode2,
  Loader2,
  MoreHorizontal,
  Wrench,
} from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import MonacoCodeEditor from '@/components/code/MonacoCodeEditor.vue'
import SerialMonitorPanel from '@/components/code/SerialMonitorPanel.vue'
import SerialPlotterPanel from '@/components/code/SerialPlotterPanel.vue'
import ResizeHandle from '@/components/layout/ResizeHandle.vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  formatBinarySize,
  formatCompileSummary,
  getArduinoBoardSpec,
} from '@/services/compilerService'
import { useCompilerStore } from '@/stores/compiler'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import type { BottomTab, EditorProblem } from '@/types/layout'

const platform = usePlatform()
const projectStore = useProjectStore()
const editorStore = useEditorStore()
const compilerStore = useCompilerStore()
const simStore = useSimulationStore()

const activeBoard = computed(() => compilerStore.resolvedActiveBoard)

const activeBoardSpec = computed(() =>
  activeBoard.value ? getArduinoBoardSpec(activeBoard.value.partId) : null,
)

const activeSketchName = computed(() => {
  if (!activeBoard.value) return 'sketch.ino'
  const fullPath = compilerStore.getSketchFilePath(activeBoard.value)
  return fullPath.split('/').pop() || 'sketch.ino'
})

const activeSource = computed(() =>
  activeBoard.value ? compilerStore.getBoardSource(activeBoard.value) : '',
)

const activeBuild = computed(() =>
  activeBoard.value ? compilerStore.getBuildState(activeBoard.value.id) : null,
)

const compileStatusLabel = computed(() => {
  if (compilerStore.isCompiling) return 'Compiling…'
  const build = activeBuild.value
  if (build?.customHexName) {
    const sz = formatBinarySize(build.sizeBytes)
    return sz ? `${build.customHexName} · ${sz}` : build.customHexName
  }
  if (build?.lastResult) {
    return formatCompileSummary(build.lastResult)
  }
  return activeBoardSpec.value?.languageLabel ?? 'Arduino C++'
})

const compileHasError = computed(() =>
  Boolean(activeBuild.value?.lastResult && !activeBuild.value.lastResult.success),
)

const tabs = computed<{ id: BottomTab; label: string }[]>(() => [
  { id: 'code', label: activeSketchName.value },
  { id: 'serial', label: 'Serial monitor' },
  { id: 'plotter', label: 'Plotter' },
  { id: 'problems', label: 'Problems' },
])

// Ensure newly placed boards always have their default Blink sketch registered
watch(
  () => compilerStore.arduinoBoards,
  (boards) => {
    for (const board of boards) {
      compilerStore.ensureBoardSketch(board)
    }
  },
  { immediate: true },
)

function isTabActive(id: BottomTab): boolean {
  return !editorStore.bottomCollapsed && editorStore.activeBottomTab === id
}

function onSourceChange(nextSource: string) {
  if (!activeBoard.value || simStore.isEditingLocked) return
  compilerStore.updateBoardSource(activeBoard.value, nextSource)
}

function onBoardSelect(event: Event) {
  const id = (event.target as HTMLSelectElement).value
  compilerStore.selectBoard(id || null)
}

async function runCompile() {
  if (!activeBoard.value || compilerStore.isCompiling || simStore.isEditingLocked) return
  const result = await compilerStore.compileBoard(platform, activeBoard.value.id)
  if (!result.success) {
    editorStore.openBottomTab('problems')
  }
}

async function uploadHex() {
  if (!activeBoard.value || simStore.isEditingLocked) return
  await compilerStore.uploadHexForBoard(platform, activeBoard.value.id)
}

const hasErrorProblems = computed(() =>
  editorStore.problems.some((p) => p.severity === 'error'),
)

function onProblemClick(problem: EditorProblem) {
  if (problem.source === 'compiler' && typeof problem.line === 'number') {
    if (problem.partInstanceId) {
      compilerStore.selectBoard(problem.partInstanceId)
    }
    editorStore.requestCodeReveal(problem.line, problem.column ?? 1, problem.partInstanceId)
    return
  }
  if (problem.wireId) {
    editorStore.selectWire(problem.wireId)
    if (problem.partInstanceId) {
      const part = projectStore.project.parts.find((p) => p.id === problem.partInstanceId)
      if (part) editorStore.requestCameraFocus(part.transform.position)
    }
    return
  }
  if (problem.partInstanceId) {
    editorStore.selectPart(problem.partInstanceId)
    const part = projectStore.project.parts.find((p) => p.id === problem.partInstanceId)
    if (part) editorStore.requestCameraFocus(part.transform.position)
  }
}
</script>

<template>
  <section
    aria-label="Bottom panel"
    class="flex shrink-0 flex-col bg-cirku-panel select-none"
    :style="editorStore.bottomCollapsed ? undefined : { height: `${editorStore.bottomHeight}px` }"
  >
    <ResizeHandle
      v-if="!editorStore.bottomCollapsed"
      axis="vertical"
      :direction="-1"
      :get-size="() => editorStore.bottomHeight"
      label="Resize bottom panel"
      @resize="editorStore.setBottomHeight"
    />

    <!-- 36 px tab strip -->
    <div
      :class="[
        'flex h-9 shrink-0 items-center justify-between gap-2 px-3',
        editorStore.bottomCollapsed
          ? 'border-t border-cirku-border'
          : 'border-b border-cirku-border',
      ]"
    >
      <div class="flex h-full min-w-0 items-center gap-1" role="tablist">
        <!-- Multi-board picker dropdown when > 1 programmable board is in the scene -->
        <select
          v-if="compilerStore.arduinoBoards.length > 1"
          :value="activeBoard?.id ?? ''"
          aria-label="Active board for code and serial"
          class="mr-1 h-6 rounded border border-cirku-border bg-cirku-subtle/80 px-1.5 text-[11px] font-medium text-cirku-text outline-none focus:border-brand"
          @change="onBoardSelect"
        >
          <option v-for="b in compilerStore.arduinoBoards" :key="b.id" :value="b.id">
            {{ b.name }}
          </option>
        </select>

        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="isTabActive(tab.id)"
          :class="[
            'relative flex h-full shrink-0 items-center gap-1.5 px-2.5 text-xs transition-colors',
            isTabActive(tab.id)
              ? 'font-medium text-cirku-text'
              : 'text-cirku-muted hover:text-cirku-text',
          ]"
          @click="editorStore.selectBottomTab(tab.id)"
        >
          <span>{{ tab.label }}</span>
          <span
            v-if="tab.id === 'problems' && editorStore.problems.length > 0"
            :class="[
              'inline-flex min-w-4 items-center justify-center rounded-full px-1.5 font-mono text-[10px] font-semibold',
              hasErrorProblems
                ? 'bg-status-error/15 text-status-error'
                : 'bg-status-warn/15 text-status-warn',
            ]"
          >
            {{ editorStore.problems.length }}
          </span>
          <span
            v-if="isTabActive(tab.id)"
            class="absolute right-2 bottom-0 left-2 h-0.5 rounded-full bg-brand"
          />
        </button>
      </div>

      <!-- Right side of tab bar: language / compile status + Compile button + Upload .hex menu + toggle -->
      <div class="flex shrink-0 items-center gap-2">
        <template v-if="activeBoard">
          <span
            :class="[
              'hidden text-[11px] sm:inline',
              compileHasError ? 'font-medium text-status-error' : 'text-cirku-muted',
            ]"
          >
            {{ compileStatusLabel }}
          </span>

          <button
            type="button"
            :disabled="compilerStore.isCompiling || simStore.isEditingLocked"
            :title="
              simStore.isEditingLocked
                ? 'Stop the simulation to compile'
                : 'Compile sketch locally with arduino-cli'
            "
            class="inline-flex h-6.5 items-center gap-1.5 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:opacity-50"
            @click="void runCompile()"
          >
            <Loader2 v-if="compilerStore.isCompiling" class="size-3 animate-spin text-brand" />
            <Wrench v-else class="size-3 text-cirku-muted" />
            <span>Compile</span>
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <button
                type="button"
                aria-label="More code options"
                :disabled="simStore.isEditingLocked"
                class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text disabled:cursor-not-allowed disabled:opacity-45"
              >
                <MoreHorizontal class="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="w-44">
              <DropdownMenuItem @select="void uploadHex()">
                <FileCode2 class="mr-2 size-3.5 text-cirku-muted" />
                <span>Upload .hex…</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </template>

        <button
          type="button"
          :aria-label="
            editorStore.bottomCollapsed ? 'Expand bottom panel' : 'Collapse bottom panel'
          "
          class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
          @click="editorStore.toggleBottomCollapsed()"
        >
          <ChevronUp v-if="editorStore.bottomCollapsed" class="size-3.5" />
          <ChevronDown v-else class="size-3.5" />
        </button>
      </div>
    </div>

    <!-- Upload .hex or simulation error strip -->
    <div
      v-if="!editorStore.bottomCollapsed && (compilerStore.uploadError || simStore.lastError)"
      role="alert"
      class="flex items-center justify-between border-b border-red-200 bg-red-50 px-3 py-1 text-[11px] text-status-error"
    >
      <span>{{ compilerStore.uploadError ?? simStore.lastError }}</span>
      <button
        type="button"
        class="text-[11px] font-medium underline"
        @click="
          () => {
            compilerStore.uploadError = null
            simStore.lastError = null
          }
        "
      >
        Dismiss
      </button>
    </div>

    <!-- Expanded body -->
    <div v-if="!editorStore.bottomCollapsed" class="min-h-0 flex-1 overflow-hidden">
      <!-- Code tab (+ side-by-side Serial monitor per 04-running-serial.png) -->
      <div v-if="editorStore.activeBottomTab === 'code'" class="flex h-full min-h-0">
        <div v-if="!activeBoard" class="flex h-full w-full items-center justify-center p-4">
          <div class="flex flex-col items-center gap-1.5 text-center text-cirku-muted">
            <Code2 class="size-4.5 opacity-60" />
            <p class="text-xs">
              Place an Uno, Nano, Pro Mini, or Mega 2560 to write Arduino C++ code
            </p>
          </div>
        </div>

        <template v-else>
          <div class="min-h-0 min-w-0 flex-[3]">
            <MonacoCodeEditor
              :model-value="activeSource"
              :diagnostics="activeBuild?.diagnostics ?? []"
              :read-only="simStore.isEditingLocked"
              :reveal-location="editorStore.codeRevealRequest"
              @update:model-value="onSourceChange"
            />
          </div>
          <div class="min-h-0 min-w-0 flex-[2] border-l border-cirku-border">
            <SerialMonitorPanel compact />
          </div>
        </template>
      </div>

      <!-- Dedicated Serial monitor tab -->
      <SerialMonitorPanel v-else-if="editorStore.activeBottomTab === 'serial'" />

      <!-- Serial Plotter tab -->
      <SerialPlotterPanel v-else-if="editorStore.activeBottomTab === 'plotter'" />

      <!-- Problems tab -->
      <div v-else class="h-full overflow-y-auto">
        <div
          v-if="editorStore.problems.length === 0"
          class="flex h-full items-center justify-center p-4"
        >
          <div class="flex flex-col items-center gap-1.5 text-center text-cirku-muted">
            <CheckCircle2 class="size-4.5 opacity-60" />
            <p class="text-xs">No problems</p>
          </div>
        </div>

        <ul v-else class="divide-y divide-cirku-border p-2" role="list" aria-label="Problems list">
          <li v-for="problem in editorStore.problems" :key="problem.id">
            <div
              class="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-cirku-text transition-colors hover:bg-cirku-subtle/70"
            >
              <AlertTriangle
                v-if="problem.severity === 'warning'"
                class="size-3.5 shrink-0 text-status-warn"
              />
              <AlertCircle v-else class="size-3.5 shrink-0 text-status-error" />
              <span class="min-w-0 flex-1 truncate">{{ problem.message }}</span>
              <span
                v-if="problem.source === 'compiler' && problem.line"
                class="shrink-0 font-mono text-[11px] text-cirku-muted"
              >
                Ln {{ problem.line }}
              </span>
              <button
                v-if="problem.partInstanceId || problem.wireId || problem.line"
                type="button"
                class="shrink-0 rounded px-2 py-0.5 text-[11px] font-medium text-brand transition-colors hover:bg-brand/10"
                @click="onProblemClick(problem)"
              >
                Show
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>
