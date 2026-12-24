<script setup lang="ts">
import CirkuLoader from '@/components/brand/CirkuLoader.vue'
import { computed, nextTick, ref } from 'vue'
import {
  Box,
  Download,
  Ellipsis,
  History,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  Trash2,
} from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  formatBytes,
  formatWhen,
  type CloudProjectRow,
} from '@/services/cloud/cloudProjectsService'
import { thumbnailPublicUrl } from '@/services/cloud/cloudAssetsService'
import { useCloudSyncStore } from '@/stores/cloudSync'

/** File → Open from cloud… (Accounts and Cloud v1, section B; step 4.3). */
const platform = usePlatform()
const cloud = useCloudSyncStore()

const query = ref('')
const renamingId = ref<string | null>(null)
const renameDraft = ref('')
const confirmDeleteId = ref<string | null>(null)
const renameInput = ref<HTMLInputElement[] | null>(null)

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return q ? cloud.projects.filter((p) => p.title.toLowerCase().includes(q)) : cloud.projects
})

function thumb(row: CloudProjectRow): string | null {
  return row.thumbnailPath ? thumbnailPublicUrl(platform, row.thumbnailPath, row.updatedAt) : null
}

function startRename(row: CloudProjectRow) {
  renamingId.value = row.id
  renameDraft.value = row.title
  void nextTick(() => renameInput.value?.[0]?.select())
}

async function commitRename(row: CloudProjectRow) {
  const title = renameDraft.value.trim()
  renamingId.value = null
  if (title && title !== row.title) await cloud.renameProject(platform, row, title)
}

async function onDelete(row: CloudProjectRow) {
  confirmDeleteId.value = null
  await cloud.deleteProject(platform, row)
}

function onOpenChange(open: boolean) {
  cloud.openDialogOpen = open
  if (!open) {
    query.value = ''
    renamingId.value = null
    confirmDeleteId.value = null
  }
}
</script>

<template>
  <Dialog :open="cloud.openDialogOpen" @update:open="onOpenChange">
    <DialogContent
      class="flex max-h-[80vh] flex-col gap-3 border-cirku-border bg-cirku-panel sm:max-w-2xl"
      data-testid="open-from-cloud"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">Open from cloud</DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          Open downloads the project to Documents/Cirku and opens it.
        </DialogDescription>
      </DialogHeader>

      <div class="flex items-center gap-2">
        <div class="relative flex-1">
          <Search
            class="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-cirku-muted"
          />
          <input
            v-model="query"
            type="search"
            placeholder="Search cloud projects"
            aria-label="Search cloud projects"
            class="h-8 w-full rounded-md border border-cirku-border bg-cirku-panel pr-2 pl-8 text-[13px] text-cirku-text outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          aria-label="Refresh"
          :disabled="cloud.projectsLoading"
          @click="void cloud.refreshProjects(platform)"
        >
          <RefreshCw :class="['size-3.5', cloud.projectsLoading && 'animate-spin']" />
        </Button>
      </div>

      <p v-if="cloud.projectsError" class="text-xs text-status-error" role="alert">
        {{ cloud.projectsError }}
      </p>

      <div class="min-h-40 flex-1 overflow-y-auto rounded-lg border border-cirku-border">
        <div
          v-if="cloud.projectsLoading && cloud.projects.length === 0"
          class="flex h-40 items-center justify-center text-xs text-cirku-muted"
        >
          <CirkuLoader :size="64" label="Loading" class="mr-3" /> Loading your cloud projects…
        </div>
        <div
          v-else-if="filtered.length === 0"
          class="flex h-40 items-center justify-center px-6 text-center text-xs text-cirku-muted"
        >
          {{
            query
              ? 'No cloud projects match your search.'
              : cloud.projectsError
                ? 'Your cloud projects could not be loaded. Press refresh to try again.'
                : 'No projects in your cloud yet. Save a project while signed in and choose “Yes” to keep it in your cloud.'
          }}
        </div>
        <ul v-else class="divide-y divide-cirku-border">
          <li
            v-for="row in filtered"
            :key="row.id"
            class="flex items-center gap-3 px-3 py-2 hover:bg-cirku-subtle/50"
            data-testid="cloud-project-row"
          >
            <div
              class="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-cirku-border bg-cirku-viewport"
            >
              <img
                v-if="thumb(row)"
                :src="thumb(row)!"
                crossorigin="anonymous"
                alt=""
                class="size-full object-cover"
              />
              <Box v-else class="size-4 text-cirku-muted" />
            </div>
            <div class="min-w-0 flex-1">
              <input
                v-if="renamingId === row.id"
                ref="renameInput"
                v-model="renameDraft"
                maxlength="200"
                aria-label="Cloud project name"
                class="h-7 w-full rounded-md border border-brand bg-cirku-panel px-2 text-[13px] text-cirku-text outline-none"
                @keydown.enter.prevent="commitRename(row)"
                @keydown.esc.prevent="renamingId = null"
                @blur="commitRename(row)"
              />
              <p v-else class="truncate text-[13px] font-medium text-cirku-text">{{ row.title }}</p>
              <p class="text-[11px] text-cirku-muted">
                Changed {{ formatWhen(row.updatedAt) }} · {{ formatBytes(row.sizeBytes) }}
              </p>
              <div
                v-if="confirmDeleteId === row.id"
                class="mt-1 flex items-center gap-2 text-[11px]"
                role="alert"
              >
                <span class="text-status-error">Delete from cloud? Local files stay.</span>
                <button type="button" class="font-medium text-status-error" @click="onDelete(row)">
                  Delete
                </button>
                <button type="button" class="text-cirku-muted" @click="confirmDeleteId = null">
                  Cancel
                </button>
              </div>
            </div>
            <Button
              size="sm"
              :disabled="cloud.busyProjectId !== null || !row.currentVersionId"
              data-testid="cloud-project-open"
              @click="void cloud.openCloudProject(platform, row)"
            >
              <Loader2 v-if="cloud.busyProjectId === row.id" class="size-3 animate-spin" />
              Open
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger as-child>
                <Button variant="ghost" size="icon-sm" :aria-label="`More for ${row.title}`">
                  <Ellipsis class="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" class="w-48">
                <DropdownMenuItem @select="startRename(row)">
                  <Pencil class="size-3.5 text-cirku-muted" /> Rename
                </DropdownMenuItem>
                <DropdownMenuItem @select="void cloud.downloadCopy(platform, row)">
                  <Download class="size-3.5 text-cirku-muted" /> Download a copy
                </DropdownMenuItem>
                <DropdownMenuItem @select="void cloud.openHistory(platform, row)">
                  <History class="size-3.5 text-cirku-muted" /> Version history
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem class="text-status-error" @select="confirmDeleteId = row.id">
                  <Trash2 class="size-3.5" /> Delete from cloud
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </li>
        </ul>
      </div>
    </DialogContent>
  </Dialog>
</template>
