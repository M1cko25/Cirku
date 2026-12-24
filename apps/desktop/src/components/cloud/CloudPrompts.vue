<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { CloudUpload, TriangleAlert } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { formatWhen } from '@/services/cloud/cloudProjectsService'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useProjectStore } from '@/stores/project'

/** Keep-in-cloud question, conflict prompt and File → Project settings (step 4.3). */
const platform = usePlatform()
const cloud = useCloudSyncStore()
const auth = useAuthStore()
const projectStore = useProjectStore()

const keepInCloud = ref(false)
watch(
  () => cloud.projectSettingsOpen,
  async (open) => {
    if (open) keepInCloud.value = (await cloud.keepInCloudForOpenProject(platform)) === true
  },
)

const conflictWhen = computed(() =>
  cloud.conflictPrompt ? formatWhen(cloud.conflictPrompt.changedAt) : '',
)

function onKeepOpenChange(open: boolean) {
  if (!open) cloud.resolveKeepPrompt(false)
}

function onConflictOpenChange(open: boolean) {
  if (!open) cloud.resolveConflict('cancel')
}

async function onKeepSwitch(value: boolean) {
  keepInCloud.value = value
  await cloud.setKeepInCloud(platform, value)
}
</script>

<template>
  <!-- Dialogs at the same level stack in mount order. These two can open while another dialog
       (Share) is already up, so they mount only when they open, which puts them on top. -->
  <!-- First save while signed in -->
  <Dialog v-if="cloud.keepPrompt" :open="true" @update:open="onKeepOpenChange">
    <DialogContent
      class="sm:max-w-md border-cirku-border bg-cirku-panel"
      data-testid="keep-in-cloud"
    >
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2 text-[15px] font-semibold text-cirku-text">
          <CloudUpload class="size-4 shrink-0 text-brand" aria-hidden="true" />
          Also keep this project in your cloud?
        </DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          "{{ cloud.keepPrompt?.projectName }}" is saved on this PC. Keeping it in your cloud lets
          you open it on other PCs and share it. You can change this later in File → Project
          settings.
        </DialogDescription>
      </DialogHeader>
      <DialogFooter class="gap-2 sm:justify-end">
        <Button variant="outline" size="sm" @click="cloud.resolveKeepPrompt(false)">
          Only on this PC
        </Button>
        <Button size="sm" data-testid="keep-in-cloud-yes" @click="cloud.resolveKeepPrompt(true)">
          Yes
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <!-- Conflict: the same project changed on another PC -->
  <Dialog v-if="cloud.conflictPrompt" :open="true" @update:open="onConflictOpenChange">
    <DialogContent
      class="sm:max-w-md border-cirku-border bg-cirku-panel"
      data-testid="sync-conflict"
    >
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2 text-[15px] font-semibold text-cirku-text">
          <TriangleAlert class="size-4 shrink-0 text-status-warn" aria-hidden="true" />
          This project changed on {{ cloud.conflictPrompt?.deviceName }}
        </DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          "{{ cloud.conflictPrompt?.projectName }}" changed on
          <span class="font-medium text-cirku-text">{{ cloud.conflictPrompt?.deviceName }}</span>
          ({{ conflictWhen }}) since you last opened it.
        </DialogDescription>
      </DialogHeader>
      <ul class="space-y-1 text-[11px] text-cirku-muted">
        <li>
          <span class="font-medium text-cirku-text">Keep mine</span>: your version replaces it.
        </li>
        <li>
          <span class="font-medium text-cirku-text">Use the cloud one</span>: your file is replaced
          by the cloud version.
        </li>
        <li>
          <span class="font-medium text-cirku-text">Keep both</span>: yours is saved as a copy.
        </li>
      </ul>
      <DialogFooter class="gap-2 sm:justify-end">
        <Button variant="outline" size="sm" @click="cloud.resolveConflict('keep-both')">
          Keep both
        </Button>
        <Button variant="outline" size="sm" @click="cloud.resolveConflict('use-cloud')">
          Use the cloud one
        </Button>
        <Button size="sm" @click="cloud.resolveConflict('keep-mine')">Keep mine</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>

  <!-- File → Project settings -->
  <Dialog
    :open="cloud.projectSettingsOpen"
    @update:open="(v: boolean) => (cloud.projectSettingsOpen = v)"
  >
    <DialogContent class="sm:max-w-md border-cirku-border bg-cirku-panel">
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text"
          >Project settings</DialogTitle
        >
        <DialogDescription class="text-xs text-cirku-muted">
          {{ projectStore.project.name }}
        </DialogDescription>
      </DialogHeader>
      <div
        v-if="auth.isSignedIn"
        class="flex items-center justify-between gap-3 rounded-lg border border-cirku-border px-3 py-2.5"
      >
        <div>
          <p class="text-[13px] font-medium text-cirku-text">Keep this project in my cloud</p>
          <p class="text-[11px] text-cirku-muted">
            Off: the project stays only on this PC. The local file is always kept.
          </p>
        </div>
        <Switch
          :model-value="keepInCloud"
          aria-label="Keep this project in my cloud"
          @update:model-value="onKeepSwitch"
        />
      </div>
      <p v-else class="text-xs text-cirku-muted">
        Sign in to keep projects in your cloud. Everything else works without an account.
      </p>
      <DialogFooter class="sm:justify-end">
        <Button size="sm" variant="outline" @click="cloud.projectSettingsOpen = false">Done</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
