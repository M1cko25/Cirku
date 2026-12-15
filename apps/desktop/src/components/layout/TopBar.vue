<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { Play, Redo2, Square, StepForward, Undo2 } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()

const isRenaming = ref(false)
const draftName = ref('')
const nameInput = ref<HTMLInputElement | null>(null)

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
    <!-- Left: Cirku brand + inline editable project name + Saved status -->
    <div class="flex min-w-0 items-center gap-2.5">
      <div class="flex items-center gap-2">
        <div
          class="flex size-6.5 shrink-0 items-center justify-center rounded-md bg-brand text-white shadow-2xs"
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="none">
            <path
              d="M15.8 7.6A5.6 5.6 0 1 0 15.8 16.4"
              stroke="currentColor"
              stroke-width="2.8"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <span class="text-[15px] font-semibold tracking-tight text-cirku-text">Cirku</span>
      </div>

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
          class="max-w-52 truncate rounded-md px-1.5 py-1 text-[13px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle"
          title="Click to rename project"
          @click="startRename"
        >
          {{ projectStore.project.name }}
        </button>

        <span class="shrink-0 text-[11px] text-cirku-muted">
          {{ projectStore.isDirty ? 'Unsaved changes' : 'Saved' }}
        </span>
      </div>
    </div>

    <!-- Middle: Run, Stop, Step + sim time (disabled until Phase 2) -->
    <div class="pointer-events-auto absolute left-1/2 -translate-x-1/2">
      <Tooltip>
        <TooltipTrigger as-child>
          <div class="flex items-center gap-1.5" aria-label="Simulation controls (Phase 2)">
            <button
              type="button"
              disabled
              class="inline-flex h-7.5 cursor-not-allowed items-center gap-1.5 rounded-md bg-brand px-3 text-xs font-medium text-white opacity-55"
            >
              <Play class="size-3 fill-current" />
              <span>Run</span>
            </button>

            <button
              type="button"
              disabled
              aria-label="Stop simulation"
              class="inline-flex size-7.5 cursor-not-allowed items-center justify-center rounded-md border border-transparent text-cirku-text opacity-40"
            >
              <Square class="size-3 fill-current" />
            </button>

            <button
              type="button"
              disabled
              aria-label="Step simulation"
              class="inline-flex size-7.5 cursor-not-allowed items-center justify-center rounded-md border border-transparent text-cirku-text opacity-40"
            >
              <StepForward class="size-3.5" />
            </button>

            <span
              class="ml-1 inline-flex h-7.5 cursor-not-allowed items-center rounded-md bg-cirku-subtle px-2.5 font-mono text-xs text-cirku-muted opacity-75"
            >
              00:00.000 1×
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom">Arrives in Phase 2</TooltipContent>
      </Tooltip>
    </div>

    <!-- Right: Undo and Redo -->
    <div class="flex items-center gap-1">
      <Tooltip>
        <TooltipTrigger as-child>
          <span class="inline-flex">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Undo"
              :disabled="!projectStore.canUndo"
              class="size-7.5 text-cirku-text disabled:text-cirku-muted"
              @click="projectStore.undo()"
            >
              <Undo2 class="size-4" />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom">Undo (Ctrl+Z)</TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger as-child>
          <span class="inline-flex">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Redo"
              :disabled="!projectStore.canRedo"
              class="size-7.5 text-cirku-text disabled:text-cirku-muted"
              @click="projectStore.redo()"
            >
              <Redo2 class="size-4" />
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom">Redo (Ctrl+Shift+Z)</TooltipContent>
      </Tooltip>
    </div>
  </header>
</template>
