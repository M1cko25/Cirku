<script setup lang="ts">
import CirkuLoader from '@/components/brand/CirkuLoader.vue'
import { computed } from 'vue'
import { Download, Loader2 } from '@lucide/vue'
import ManualLink from '@/components/common/ManualLink.vue'
import { MANUAL_PAGES } from '@/services/manual'
import { usePlatform } from '@cirku/ui'
import { formatMissingCorePrompt } from '@/services/toolchainService'
import { useCompilerStore } from '@/stores/compiler'

const platform = usePlatform()
const compilerStore = useCompilerStore()

const prompt = computed(() => compilerStore.pendingCorePrompt)
const isDownloading = computed(
  () => prompt.value !== null && compilerStore.activeCoreActionId === prompt.value.coreId,
)

async function onDownload() {
  if (!prompt.value) return
  const ok = await compilerStore.installCore(platform, prompt.value.coreId)
  if (ok) {
    compilerStore.dismissCorePrompt()
  }
}

function onLater() {
  if (isDownloading.value) return
  compilerStore.dismissCorePrompt()
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="prompt"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cirku-core-download-title"
    >
      <div
        class="w-full max-w-md rounded-xl border border-cirku-border bg-cirku-panel p-5 shadow-xl"
      >
        <div class="flex items-start gap-3">
          <div
            class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand/10 text-brand"
          >
            <Download class="size-4.5" />
          </div>
          <div class="min-w-0 flex-1">
            <h2 id="cirku-core-download-title" class="text-sm font-semibold text-cirku-text">
              Download {{ prompt.displayName }} compiler
            </h2>
            <p class="mt-1 text-xs leading-relaxed text-cirku-muted">
              {{ formatMissingCorePrompt(prompt) }}
            </p>
          </div>
        </div>

        <div
          v-if="isDownloading"
          class="mt-4 rounded-lg border border-cirku-border bg-cirku-subtle/50 p-3"
        >
          <div class="flex items-center justify-between text-xs text-cirku-text">
            <span class="flex items-center gap-1.5 font-medium">
              <CirkuLoader :size="32" label="Downloading" />
              {{
                compilerStore.toolchainProgress?.message ??
                `Downloading ${prompt.displayName} compiler…`
              }}
            </span>
            <span class="font-mono text-[11px] text-cirku-muted">
              {{ compilerStore.toolchainProgress?.percent ?? 10 }} %
            </span>
          </div>
          <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-cirku-border">
            <div
              class="h-full rounded-full bg-brand transition-all duration-150"
              :style="{ width: `${compilerStore.toolchainProgress?.percent ?? 15}%` }"
            />
          </div>
        </div>

        <div
          v-if="compilerStore.coreActionError"
          role="alert"
          class="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-status-error"
        >
          {{ compilerStore.coreActionError }}
          <ManualLink :path="MANUAL_PAGES.downloadFails" about="failed downloads" class="ml-1" />
        </div>

        <div class="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            :disabled="isDownloading"
            class="inline-flex h-8 items-center rounded-md border border-cirku-border bg-cirku-panel px-3 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle disabled:opacity-50"
            @click="onLater"
          >
            Later
          </button>
          <button
            type="button"
            :disabled="isDownloading"
            class="inline-flex h-8 items-center gap-1.5 rounded-md bg-brand px-3.5 text-xs font-medium text-white transition-colors hover:bg-brand-hover disabled:opacity-60"
            @click="void onDownload()"
          >
            <Loader2 v-if="isDownloading" class="size-3.5 animate-spin" />
            <Download v-else class="size-3.5" />
            <span>{{ isDownloading ? 'Downloading…' : 'Download' }}</span>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
