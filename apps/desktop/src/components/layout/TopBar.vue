<script setup lang="ts">
import CirkuLoader from '@/components/brand/CirkuLoader.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { Pause, Play, Redo2, Settings, Share2, Square, StepForward, Undo2 } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import AccountButton from '@/components/account/AccountButton.vue'
import UploadToBoardButton from '@/components/hardware/UploadToBoardButton.vue'
import HelpMenu from '@/components/layout/HelpMenu.vue'
import FileMenu from '@/components/layout/FileMenu.vue'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useAuthStore } from '@/stores/auth'
import { useEditorStore } from '@/stores/editor'
import { useShareStore } from '@/stores/share'
import { useProjectStore } from '@/stores/project'
import { useProjectFilesStore } from '@/stores/projectFiles'
import { SIM_SPEED_OPTIONS, useSimulationStore, type SimSpeed } from '@/stores/simulation'
import type { ViewMode } from '@/types/layout'

const platform = usePlatform()
const editorStore = useEditorStore()
const projectStore = useProjectStore()
const filesStore = useProjectFilesStore()
const simStore = useSimulationStore()
const authStore = useAuthStore()
const shareStore = useShareStore()

const viewModeOptions: readonly { value: ViewMode; label: string }[] = [
  { value: '3d', label: '3D' },
  { value: 'breadboard', label: 'Breadboard' },
  { value: 'split', label: 'Split' },
  { value: 'dashboard', label: 'Dashboard' },
]

function onSpeedChange(event: Event) {
  const val = Number((event.target as HTMLSelectElement).value) as SimSpeed
  if (SIM_SPEED_OPTIONS.includes(val)) {
    simStore.setSpeed(val)
  }
}

const isRenaming = ref(false)
const draftName = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

const modKey = computed(() => (platform.os === 'macos' ? 'Cmd' : 'Ctrl'))

const titleButtonTooltip = computed(() =>
  filesStore.currentFilePath
    ? `${filesStore.currentFilePath} — Click to rename project`
    : 'Click to rename project',
)

function startRename() {
  draftName.value = projectStore.project.name
  isRenaming.value = true
  nextTick(() => {
    nameInput.value?.focus()
    nameInput.value?.select()
  })
}

function commitRename() {
  if (!isRenaming.value) return
  const trimmed = draftName.value.trim()
  isRenaming.value = false
  if (trimmed && trimmed !== projectStore.project.name) {
    projectStore.run('rename_project', { name: trimmed })
  }
}

function cancelRename() {
  isRenaming.value = false
  draftName.value = projectStore.project.name
}

watch(
  () => projectStore.project.name,
  (name) => {
    if (!isRenaming.value) draftName.value = name
  },
)
</script>

<template>
  <header
    class="relative flex h-12 shrink-0 items-center justify-between border-b border-cirku-border bg-cirku-panel px-3 select-none"
  >
    <!-- Left: Cirku File menu + file/project name + save status -->
    <div class="flex min-w-0 items-center gap-2">
      <FileMenu />

      <span class="h-4 w-px bg-cirku-border" aria-hidden="true" />

      <div class="flex min-w-0 items-center gap-2">
        <input
          v-if="isRenaming"
          ref="nameInput"
          v-model="draftName"
          type="text"
          maxlength="200"
          aria-label="Project name"
          class="h-7 w-44 rounded-md border border-brand bg-cirku-panel px-2 text-[13px] font-medium text-cirku-text outline-none ring-2 ring-brand/20"
          @keydown.enter.prevent="commitRename"
          @keydown.esc.prevent="cancelRename"
          @blur="commitRename"
        />
        <button
          v-else
          type="button"
          class="max-w-56 truncate rounded-md px-1.5 py-1 text-[13px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle"
          :title="titleButtonTooltip"
          @click="startRename"
        >
          {{ filesStore.displayTitle }}
        </button>

        <span
          v-if="filesStore.saveStatus === 'saving'"
          class="shrink-0 text-[11px] text-cirku-muted"
        >
          Saving…
        </span>

        <Tooltip v-else-if="filesStore.saveStatus === 'error'">
          <TooltipTrigger as-child>
            <button
              type="button"
              class="shrink-0 rounded px-1 py-0.5 text-[11px] font-medium text-status-error transition-colors hover:bg-status-error/10"
              @click="void filesStore.saveProject(platform)"
            >
              Couldn't save
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {{ filesStore.saveError || 'Could not save file' }} · Click to retry
          </TooltipContent>
        </Tooltip>

        <span
          v-else-if="filesStore.saveStatus === 'dirty'"
          class="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-cirku-muted"
        >
          <span class="size-1.5 rounded-full bg-brand" aria-hidden="true" />
          <span>Unsaved changes</span>
        </span>

        <span v-else class="shrink-0 text-[11px] text-cirku-muted">Saved</span>
      </div>
    </div>

    <!-- Middle: Run / Running pill, Pause, Stop, Step + sim clock & speed selector (2.6) -->
    <div class="pointer-events-auto absolute left-1/2 -translate-x-1/2">
      <div class="flex items-center gap-1.5" role="group" aria-label="Simulation controls">
        <!-- Running green pill + Pause when running; orange Run/Resume when idle/paused -->
        <template v-if="simStore.isRunning">
          <span
            class="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-status-run-subtle px-3 text-xs font-medium text-status-run"
            role="status"
          >
            <span class="size-2 rounded-full bg-status-run" aria-hidden="true" />
            <span>Running</span>
          </span>

          <Tooltip>
            <TooltipTrigger as-child>
              <button
                type="button"
                aria-label="Pause simulation"
                class="inline-flex size-7.5 items-center justify-center rounded-md border border-transparent text-cirku-text transition-colors hover:bg-cirku-subtle"
                @click="simStore.pause()"
              >
                <Pause class="size-3.5 fill-current" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">Pause simulation</TooltipContent>
          </Tooltip>
        </template>

        <Tooltip v-else>
          <TooltipTrigger as-child>
            <button
              type="button"
              :disabled="simStore.isCompiling"
              aria-label="Run simulation"
              data-tour="run"
              class="inline-flex h-7.5 items-center gap-1.5 rounded-md bg-brand px-3 text-xs font-medium text-white transition-colors hover:bg-brand/90 disabled:cursor-wait disabled:opacity-70"
              @click="void simStore.startOrResume(platform)"
            >
              <CirkuLoader v-if="simStore.isCompiling" :size="16" label="Compiling" />
              <Play v-else class="size-3 fill-current" />
              <span>
                {{ simStore.isCompiling ? 'Compiling…' : simStore.isPaused ? 'Resume' : 'Run' }}
              </span>
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {{ simStore.isPaused ? 'Resume simulation' : 'Compile (if needed) and run' }}
          </TooltipContent>
        </Tooltip>

        <!-- Stop -->
        <Tooltip>
          <TooltipTrigger as-child>
            <span class="inline-flex">
              <button
                type="button"
                :disabled="!simStore.isLive"
                aria-label="Stop simulation"
                class="inline-flex size-7.5 items-center justify-center rounded-md border border-transparent text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:opacity-40"
                @click="simStore.stop()"
              >
                <Square class="size-3 fill-current" />
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom">Stop simulation and unlock editing</TooltipContent>
        </Tooltip>

        <!-- Step (one time slice) -->
        <Tooltip>
          <TooltipTrigger as-child>
            <span class="inline-flex">
              <button
                type="button"
                :disabled="simStore.isCompiling"
                aria-label="Step simulation"
                class="inline-flex size-7.5 items-center justify-center rounded-md border border-transparent text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:opacity-40"
                @click="void simStore.stepOnce(platform)"
              >
                <StepForward class="size-3.5" />
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom">Step one time slice (1 ms)</TooltipContent>
        </Tooltip>

        <!-- Flash the real board (Real Boards USB v1, section A) -->
        <UploadToBoardButton />

        <!-- Sim clock + speed selector -->
        <div
          class="ml-1 inline-flex h-7.5 items-center gap-1 rounded-md bg-cirku-subtle px-2 font-mono text-xs text-cirku-text"
        >
          <span aria-label="Simulation clock">{{ simStore.formattedSimTime }}</span>
          <select
            :value="simStore.speed"
            aria-label="Simulation speed"
            class="cursor-pointer bg-transparent font-mono text-[11px] font-medium text-cirku-muted outline-none hover:text-cirku-text"
            @change="onSpeedChange"
          >
            <option v-for="opt in SIM_SPEED_OPTIONS" :key="opt" :value="opt">{{ opt }}×</option>
          </select>
        </div>
      </div>
    </div>

    <!-- Right: 3D / Breadboard / Split / Dashboard view switch (2.4, 5.6) + Undo and Redo -->
    <div class="flex items-center gap-2">
      <div
        role="group"
        aria-label="Viewport view mode"
        class="inline-flex h-7.5 items-center rounded-lg bg-cirku-subtle p-0.5"
      >
        <button
          v-for="opt in viewModeOptions"
          :key="opt.value"
          type="button"
          :aria-pressed="editorStore.viewMode === opt.value"
          :class="[
            'h-6.5 rounded-md px-2.5 text-xs font-medium transition-colors',
            editorStore.viewMode === opt.value
              ? 'bg-cirku-panel text-cirku-text shadow-2xs'
              : 'text-cirku-muted hover:text-cirku-text',
          ]"
          @click="editorStore.setViewMode(opt.value)"
        >
          {{ opt.label }}
        </button>
      </div>

      <span class="h-4 w-px bg-cirku-border" aria-hidden="true" />

      <div class="flex items-center gap-0.5">
        <Tooltip>
          <TooltipTrigger as-child>
            <span class="inline-flex">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Undo"
                :disabled="simStore.isEditingLocked || !projectStore.canUndo"
                class="size-7.5 text-cirku-text disabled:text-cirku-muted"
                @click="projectStore.undo()"
              >
                <Undo2 class="size-4" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {{ simStore.isEditingLocked ? 'Stop the simulation to edit' : `Undo (${modKey}+Z)` }}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger as-child>
            <span class="inline-flex">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Redo"
                :disabled="simStore.isEditingLocked || !projectStore.canRedo"
                class="size-7.5 text-cirku-text disabled:text-cirku-muted"
                @click="projectStore.redo()"
              >
                <Redo2 class="size-4" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            {{
              simStore.isEditingLocked ? 'Stop the simulation to edit' : `Redo (${modKey}+Shift+Z)`
            }}
          </TooltipContent>
        </Tooltip>
      </div>

      <span
        v-if="authStore.status === 'signed-in' || authStore.status === 'signed-out'"
        class="h-4 w-px bg-cirku-border"
        aria-hidden="true"
      />

      <button
        type="button"
        aria-label="Settings"
        title="Settings (Ctrl+,)"
        data-testid="top-bar-settings"
        class="inline-flex h-7.5 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle"
        @click="editorStore.setSettingsOpen(true)"
      >
        <Settings class="size-3.5" />
        Settings
      </button>

      <HelpMenu />

      <!-- Share (Accounts and Cloud v1 C, step 4.5); signed out it asks to sign in first -->
      <button
        v-if="authStore.status === 'signed-in' || authStore.status === 'signed-out'"
        type="button"
        data-testid="top-bar-share"
        :disabled="filesStore.readOnlyShare !== null"
        class="inline-flex h-7.5 items-center gap-1.5 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle disabled:opacity-40"
        @click="shareStore.openShareDialog(platform)"
      >
        <Share2 class="size-3.5" />
        Share
      </button>

      <!-- Account (Accounts and Cloud v1 A, step 4.2) -->
      <AccountButton />
    </div>
  </header>
</template>
