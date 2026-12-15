<script setup lang="ts">
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const editorStore = useEditorStore()
const projectStore = useProjectStore()
</script>

<template>
  <footer
    class="flex h-6 shrink-0 items-center justify-between border-t border-cirku-border bg-cirku-panel px-3 text-[11px] text-cirku-muted select-none"
  >
    <div class="flex items-center gap-2">
      <span class="size-1.5 rounded-full bg-cirku-muted/50" aria-hidden="true" />
      <span>Ready</span>
    </div>

    <div class="flex items-center gap-2.5">
      <button
        type="button"
        class="rounded px-1 py-0.5 text-[11px] text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.setDiagnosticsOpen(true)"
      >
        Diagnostics
      </button>
      <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      <span class="font-mono">{{ editorStore.fps }} fps</span>
      <span class="text-cirku-border-strong" aria-hidden="true">·</span>
      <span>{{ projectStore.isDirty ? 'Not saved' : 'Saved locally' }}</span>
    </div>
  </footer>
</template>
