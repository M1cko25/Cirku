<script setup lang="ts">
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Terminal } from '@lucide/vue'
import ResizeHandle from '@/components/layout/ResizeHandle.vue'
import { useEditorStore } from '@/stores/editor'
import type { BottomTab } from '@/types/layout'

const editorStore = useEditorStore()

const tabs: { id: BottomTab; label: string }[] = [
  { id: 'serial', label: 'Serial monitor' },
  { id: 'problems', label: 'Problems' },
]

function isTabActive(id: BottomTab): boolean {
  return !editorStore.bottomCollapsed && editorStore.activeBottomTab === id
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
        'flex h-9 shrink-0 items-center justify-between px-3',
        editorStore.bottomCollapsed
          ? 'border-t border-cirku-border'
          : 'border-b border-cirku-border',
      ]"
    >
      <div class="flex h-full items-center gap-1" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="isTabActive(tab.id)"
          :class="[
            'relative flex h-full items-center gap-1.5 px-2.5 text-xs transition-colors',
            isTabActive(tab.id)
              ? 'font-medium text-cirku-text'
              : 'text-cirku-muted hover:text-cirku-text',
          ]"
          @click="editorStore.selectBottomTab(tab.id)"
        >
          <span>{{ tab.label }}</span>
          <span
            v-if="tab.id === 'problems' && editorStore.problems.length > 0"
            class="inline-flex min-w-4 items-center justify-center rounded-full bg-status-error/15 px-1.5 font-mono text-[10px] font-semibold text-status-error"
          >
            {{ editorStore.problems.length }}
          </span>
          <span
            v-if="isTabActive(tab.id)"
            class="absolute right-2 bottom-0 left-2 h-0.5 rounded-full bg-brand"
          />
        </button>
      </div>

      <button
        type="button"
        :aria-label="editorStore.bottomCollapsed ? 'Expand bottom panel' : 'Collapse bottom panel'"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.toggleBottomCollapsed()"
      >
        <ChevronUp v-if="editorStore.bottomCollapsed" class="size-3.5" />
        <ChevronDown v-else class="size-3.5" />
      </button>
    </div>

    <!-- Expanded body -->
    <div v-if="!editorStore.bottomCollapsed" class="min-h-0 flex-1 overflow-y-auto">
      <div
        v-if="editorStore.activeBottomTab === 'serial'"
        class="flex h-full items-center justify-center p-4"
      >
        <div class="flex flex-col items-center gap-1.5 text-center text-cirku-muted">
          <Terminal class="size-4.5 opacity-60" />
          <p class="text-xs">Run a board to see its serial output</p>
        </div>
      </div>

      <div
        v-else-if="editorStore.problems.length === 0"
        class="flex h-full items-center justify-center p-4"
      >
        <div class="flex flex-col items-center gap-1.5 text-center text-cirku-muted">
          <CheckCircle2 class="size-4.5 opacity-60" />
          <p class="text-xs">No problems</p>
        </div>
      </div>

      <ul v-else class="divide-y divide-cirku-border p-2" role="list" aria-label="Problems list">
        <li
          v-for="problem in editorStore.problems"
          :key="problem.id"
          class="flex items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-cirku-text hover:bg-cirku-subtle/60"
        >
          <AlertCircle class="size-3.5 shrink-0 text-status-error" />
          <span>{{ problem.message }}</span>
        </li>
      </ul>
    </div>
  </section>
</template>
