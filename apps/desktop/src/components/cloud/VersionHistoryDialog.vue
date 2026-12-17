<script setup lang="ts">
import { AI_VERSION_SUFFIX } from '@/stores/project'
import { Loader2, Monitor, Sparkles } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatBytes } from '@/services/cloud/cloudProjectsService'
import { useCloudSyncStore } from '@/stores/cloudSync'

/** Version history (Accounts and Cloud v1, section B): open a saved version as a copy. */
const platform = usePlatform()
const cloud = useCloudSyncStore()

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
</script>

<template>
  <Dialog
    :open="cloud.historyProject !== null"
    @update:open="(open: boolean) => !open && cloud.closeHistory()"
  >
    <DialogContent
      class="flex max-h-[75vh] flex-col gap-3 border-cirku-border bg-cirku-panel sm:max-w-lg"
      data-testid="version-history"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">Version history</DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          {{ cloud.historyProject?.title }} · Opening a version makes a copy; nothing is replaced.
        </DialogDescription>
      </DialogHeader>
      <p v-if="cloud.versionsError" class="text-xs text-status-error" role="alert">
        {{ cloud.versionsError }}
      </p>
      <div class="min-h-24 flex-1 overflow-y-auto rounded-lg border border-cirku-border">
        <div
          v-if="cloud.versionsLoading"
          class="flex h-24 items-center justify-center text-xs text-cirku-muted"
        >
          <Loader2 class="mr-2 size-4 animate-spin" /> Loading versions…
        </div>
        <ul v-else class="divide-y divide-cirku-border">
          <li
            v-for="(version, index) in cloud.versions"
            :key="version.id"
            class="flex items-center gap-3 px-3 py-2"
            data-testid="version-row"
          >
            <div class="min-w-0 flex-1">
              <p class="text-[13px] font-medium text-cirku-text">
                {{ formatDate(version.createdAt) }}
                <span
                  v-if="index === 0"
                  class="ml-1 rounded bg-brand-subtle px-1 py-0.5 text-[10px] font-medium text-brand"
                >
                  Current
                </span>
              </p>
              <p class="flex items-center gap-1 text-[11px] text-cirku-muted">
                <Sparkles
                  v-if="version.deviceName?.endsWith(AI_VERSION_SUFFIX)"
                  class="size-3 text-brand"
                />
                <Monitor v-else class="size-3" />
                {{ version.deviceName || 'Unknown PC' }} ·
                {{ formatBytes(version.sizeBytes) }}
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              @click="void cloud.openVersionAsCopy(platform, version)"
            >
              Open this version
            </Button>
          </li>
        </ul>
      </div>
    </DialogContent>
  </Dialog>
</template>
