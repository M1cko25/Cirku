<script setup lang="ts">
import { computed, ref } from 'vue'
import { CheckCircle2, CircleAlert, Copy, Download, X } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import CirkuLoader from '@/components/brand/CirkuLoader.vue'
import { useCompilerStore } from '@/stores/compiler'
import { useEditorStore } from '@/stores/editor'
import { useHardwareStore } from '@/stores/hardware'

/** Progress strip at the bottom of the Code panel (Real Boards USB v1, section B2/B4). */
const platform = usePlatform()
const hw = useHardwareStore()
const compilerStore = useCompilerStore()
const editorStore = useEditorStore()

const showDetails = ref(false)
const copied = ref(false)

const u = computed(() => hw.upload)
const busy = computed(() => u.value?.phase === 'compiling' || u.value?.phase === 'uploading')

const label = computed(() => {
  const s = u.value
  if (!s) return ''
  if (s.phase === 'compiling') return 'Compiling for real hardware…'
  if (s.phase === 'uploading')
    return `Uploading…${s.percent === null ? '' : ` ${Math.round(s.percent)}%`}`
  if (s.phase === 'done') return `Done: uploaded to ${s.boardLabel} on ${s.port}`
  return s.errorTitle ?? 'The upload failed.'
})

const downloadingCore = computed(
  () => u.value?.coreId !== null && compilerStore.activeCoreActionId === u.value?.coreId,
)

async function copyCommand() {
  if (!u.value?.copyCommand) return
  await navigator.clipboard?.writeText(u.value.copyCommand)
  copied.value = true
}

function openSerial() {
  const s = u.value
  if (!s) return
  void hw.showRealSerial(s.port, s.boardId)
  editorStore.openBottomTab('serial')
}

async function downloadCore() {
  const id = u.value?.coreId
  if (!id) return
  const ok = await compilerStore.installCore(platform, id as never)
  if (ok) {
    compilerStore.pendingCorePrompt = null
    if (u.value) await hw.uploadBoard(u.value.boardId, u.value.port)
  }
}

function retry() {
  if (u.value) void hw.uploadBoard(u.value.boardId, u.value.port)
}
</script>

<template>
  <div
    v-if="u"
    data-testid="hw-upload-strip"
    role="status"
    :class="[
      'shrink-0 border-t px-3 py-1.5 text-[11px]',
      u.phase === 'done'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
        : u.phase === 'error'
          ? 'border-red-200 bg-red-50 text-status-error'
          : 'border-cirku-border bg-cirku-subtle/60 text-cirku-text',
    ]"
  >
    <div class="flex items-center gap-2">
      <CirkuLoader v-if="busy" :size="16" label="Uploading" />
      <CheckCircle2 v-else-if="u.phase === 'done'" class="size-3.5 shrink-0" />
      <CircleAlert v-else class="size-3.5 shrink-0" />
      <span class="min-w-0 flex-1 truncate font-medium" :title="label">{{ label }}</span>

      <button
        v-if="u.phase === 'done'"
        type="button"
        class="rounded px-2 py-0.5 font-medium underline"
        @click="openSerial"
      >
        Open Serial Monitor
      </button>
      <template v-if="u.phase === 'error'">
        <button
          v-if="u.coreId"
          type="button"
          class="inline-flex items-center gap-1 rounded bg-brand px-2 py-0.5 font-medium text-white disabled:opacity-60"
          :disabled="downloadingCore"
          data-testid="hw-upload-download-core"
          @click="void downloadCore()"
        >
          <Download class="size-3" />
          {{ downloadingCore ? 'Downloading…' : 'Download' }}
        </button>
        <button
          v-if="u.copyCommand"
          type="button"
          class="inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium underline"
          @click="void copyCommand()"
        >
          <Copy class="size-3" />
          {{ copied ? 'Copied' : 'Copy command' }}
        </button>
        <button
          v-if="u.log"
          type="button"
          class="rounded px-2 py-0.5 font-medium underline"
          @click="showDetails = !showDetails"
        >
          {{ showDetails ? 'Hide details' : 'Show details' }}
        </button>
        <button type="button" class="rounded px-2 py-0.5 font-medium underline" @click="retry">
          Try again
        </button>
      </template>
      <button
        v-if="!busy"
        type="button"
        aria-label="Dismiss upload message"
        class="inline-flex size-5 items-center justify-center rounded hover:bg-black/5"
        @click="hw.dismissUpload()"
      >
        <X class="size-3" />
      </button>
    </div>

    <div
      v-if="busy"
      class="mt-1 h-1 w-full overflow-hidden rounded-full bg-cirku-border"
      aria-hidden="true"
    >
      <div
        class="h-full rounded-full bg-brand transition-all duration-150"
        :style="{ width: `${u.percent ?? (u.phase === 'compiling' ? 15 : 50)}%` }"
      />
    </div>

    <ul
      v-if="u.phase === 'error' && u.diagnostics.length > 0"
      class="mt-1 max-h-24 space-y-0.5 overflow-y-auto font-mono"
    >
      <li v-for="(d, i) in u.diagnostics.slice(0, 20)" :key="i">
        <button
          type="button"
          class="text-left hover:underline"
          :data-testid="`hw-diagnostic-${i}`"
          @click="hw.revealDiagnostic(d)"
        >
          Ln {{ d.line }}: {{ d.message }}
        </button>
      </li>
    </ul>
    <pre
      v-if="showDetails && u.log"
      class="mt-1 max-h-32 overflow-auto rounded bg-white/70 p-1.5 font-mono text-[10px] whitespace-pre-wrap text-cirku-text select-text"
      >{{ u.log }}</pre>
  </div>
</template>
