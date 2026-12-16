<script setup lang="ts">
import { computed } from 'vue'
import { Cloud, CloudExclamationPoint, CloudCheck, CloudOff, Loader2 } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useCloudSyncStore } from '@/stores/cloudSync'

/** Status bar cloud icon next to "Saved" (Accounts and Cloud v1, section B). */
const platform = usePlatform()
const cloud = useCloudSyncStore()

const label = computed(() => {
  switch (cloud.syncState) {
    case 'synced':
      return 'Synced'
    case 'syncing':
      return 'Syncing…'
    case 'offline':
      return 'Offline, will sync later'
    case 'error':
      return 'Sync error'
    case 'local-only':
      return 'Only on this PC'
    default:
      return null
  }
})

function onClick() {
  if (cloud.syncState === 'error' || cloud.syncState === 'offline') {
    void cloud.syncNow(platform)
  } else if (cloud.syncState === 'local-only' || cloud.syncState === 'synced') {
    cloud.projectSettingsOpen = true
  }
}
</script>

<template>
  <template v-if="label">
    <span class="text-cirku-border-strong" aria-hidden="true">·</span>
    <Tooltip>
      <TooltipTrigger as-child>
        <button
          type="button"
          data-testid="cloud-sync-status"
          :class="[
            'inline-flex items-center gap-1 rounded px-1 py-0.5 text-[11px] transition-colors hover:bg-cirku-subtle',
            cloud.syncState === 'error' ? 'text-status-error' : 'text-cirku-muted',
          ]"
          @click="onClick"
        >
          <Loader2 v-if="cloud.syncState === 'syncing'" class="size-3 animate-spin" />
          <CloudCheck v-else-if="cloud.syncState === 'synced'" class="size-3" />
          <CloudOff v-else-if="cloud.syncState === 'offline'" class="size-3" />
          <CloudExclamationPoint v-else-if="cloud.syncState === 'error'" class="size-3" />
          <Cloud v-else class="size-3" />
          <span>{{ label }}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="top">
        <template v-if="cloud.syncState === 'error'">
          {{ cloud.syncError || 'Could not sync' }} · Click to retry
        </template>
        <template v-else-if="cloud.syncState === 'offline'">Click to try again now</template>
        <template v-else>Cloud sync · Click for project settings</template>
      </TooltipContent>
    </Tooltip>
  </template>
</template>
