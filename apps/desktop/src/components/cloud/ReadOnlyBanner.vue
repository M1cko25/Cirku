<script setup lang="ts">
import { GitFork, Lock } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { useProjectFilesStore } from '@/stores/projectFiles'
import { useShareStore } from '@/stores/share'

/** Yellow bar for a shared project opened read-only (Accounts and Cloud v1, section C). */
const platform = usePlatform()
const files = useProjectFilesStore()
const share = useShareStore()
</script>

<template>
  <div
    v-if="files.readOnlyShare"
    role="status"
    data-testid="read-only-banner"
    class="flex h-9 shrink-0 items-center justify-between gap-3 border-b border-amber-300 bg-amber-100 px-3 text-xs text-amber-950"
  >
    <div class="flex min-w-0 items-center gap-2">
      <Lock class="size-3.5 shrink-0" aria-hidden="true" />
      <span class="truncate">
        Shared by <span class="font-semibold">{{ files.readOnlyShare.ownerName }}</span> · read-only
        <span v-if="files.readOnlySaveAttempts > 0" class="ml-1 font-medium">
          · To keep changes, Remix it into your own copy.
        </span>
      </span>
    </div>
    <button
      type="button"
      data-testid="remix"
      class="inline-flex h-6.5 shrink-0 items-center gap-1.5 rounded-md bg-amber-950 px-2.5 font-medium text-amber-50 transition-colors hover:bg-amber-900"
      @click="void share.remix(platform)"
    >
      <GitFork class="size-3.5" />
      Remix
    </button>
  </div>
</template>
