<script setup lang="ts">
import { computed } from 'vue'
import {
  ChevronDown,
  CloudDownload,
  SlidersHorizontal,
  Clock,
  FilePlus2,
  Folder,
  FolderOpen,
  Import,
  LogOut,
  Save,
  SaveAll,
  Settings,
  Store,
  Trash2,
} from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import CirkuLogo from '@/components/brand/CirkuLogo.vue'
import { pickModelFileFromDialog } from '@/services/modelImportService'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useEditorStore } from '@/stores/editor'
import { useMarketStore } from '@/stores/market'
import { useProjectFilesStore } from '@/stores/projectFiles'

const platform = usePlatform()
const editorStore = useEditorStore()
const filesStore = useProjectFilesStore()
const cloud = useCloudSyncStore()
const auth = useAuthStore()
const market = useMarketStore()

async function onImportModel() {
  const picked = await pickModelFileFromDialog(platform)
  if (picked) {
    editorStore.openModelImport(picked)
  }
}

const modKey = computed(() => (platform.os === 'macos' ? 'Cmd' : 'Ctrl'))

function onOpenChange(open: boolean) {
  if (open) {
    void filesStore.refreshRecentFiles(platform)
  }
}
</script>

<template>
  <DropdownMenu @update:open="onOpenChange">
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        aria-label="File menu"
        class="inline-flex h-8 items-center gap-2 rounded-md px-1.5 text-cirku-text transition-colors hover:bg-cirku-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 data-[state=open]:bg-cirku-subtle"
      >
        <CirkuLogo />
        <span class="text-[15px] font-semibold tracking-tight text-cirku-text">Cirku</span>
        <ChevronDown class="size-3.5 text-cirku-muted" aria-hidden="true" />
      </button>
    </DropdownMenuTrigger>

    <DropdownMenuContent align="start" class="w-60">
      <DropdownMenuItem data-testid="file-new-project" @select="filesStore.openNewProjectDialog()">
        <FilePlus2 class="size-3.5 shrink-0 text-cirku-muted" />
        <span>New project</span>
        <DropdownMenuShortcut>{{ modKey }}+N</DropdownMenuShortcut>
      </DropdownMenuItem>

      <DropdownMenuItem @select="void filesStore.openProjectDialog(platform)">
        <FolderOpen class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Open…</span>
        <DropdownMenuShortcut>{{ modKey }}+O</DropdownMenuShortcut>
      </DropdownMenuItem>

      <DropdownMenuItem
        v-if="auth.status !== 'unavailable'"
        data-testid="file-open-from-cloud"
        @select="cloud.openFromCloudDialog(platform)"
      >
        <CloudDownload class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Open from cloud…</span>
      </DropdownMenuItem>

      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <Clock class="size-3.5 shrink-0 text-cirku-muted" />
          <span>Open recent</span>
        </DropdownMenuSubTrigger>

        <DropdownMenuSubContent class="w-76">
          <template v-if="filesStore.recentFiles.length === 0">
            <DropdownMenuItem disabled class="text-xs text-cirku-muted">
              No recent projects
            </DropdownMenuItem>
          </template>

          <template v-else>
            <DropdownMenuItem
              v-for="entry in filesStore.recentFiles"
              :key="entry.path"
              :class="[
                'flex-col items-start gap-0.5 py-1.5',
                entry.missing && 'text-cirku-muted opacity-60',
              ]"
              :title="entry.missing ? `${entry.path} (File not found)` : entry.path"
              @select="void filesStore.openRecentEntry(platform, entry)"
            >
              <div class="flex w-full items-center justify-between gap-2">
                <span class="truncate text-[13px] font-medium">
                  {{ entry.name }}
                </span>
                <span
                  v-if="entry.missing"
                  class="shrink-0 rounded bg-cirku-subtle px-1 py-0.5 text-[10px] font-normal text-cirku-muted"
                >
                  Missing
                </span>
              </div>
              <span class="w-full truncate font-mono text-[11px] text-cirku-muted">
                {{ entry.folder || entry.path }}
              </span>
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            <DropdownMenuItem @select="void filesStore.clearRecent(platform)">
              <Trash2 class="size-3.5 shrink-0 text-cirku-muted" />
              <span>Clear recent</span>
            </DropdownMenuItem>
          </template>
        </DropdownMenuSubContent>
      </DropdownMenuSub>

      <DropdownMenuItem @select="void filesStore.saveProject(platform)">
        <Save class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Save</span>
        <DropdownMenuShortcut>{{ modKey }}+S</DropdownMenuShortcut>
      </DropdownMenuItem>

      <DropdownMenuItem @select="void filesStore.saveProjectAs(platform)">
        <SaveAll class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Save as…</span>
        <DropdownMenuShortcut>{{ modKey }}+Shift+S</DropdownMenuShortcut>
      </DropdownMenuItem>

      <DropdownMenuItem
        v-if="market.available"
        data-testid="file-publish"
        :disabled="filesStore.readOnlyShare !== null"
        @select="market.openPublish(platform)"
      >
        <Store class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Publish to marketplace…</span>
      </DropdownMenuItem>

      <DropdownMenuSeparator />

      <DropdownMenuItem @select="void onImportModel()">
        <Import class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Import model…</span>
      </DropdownMenuItem>

      <DropdownMenuSeparator />

      <DropdownMenuItem
        :disabled="!filesStore.canRevealInFolder"
        @select="void filesStore.revealCurrentInFolder(platform)"
      >
        <Folder class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Show in folder</span>
      </DropdownMenuItem>

      <DropdownMenuItem
        v-if="auth.status !== 'unavailable'"
        @select="cloud.projectSettingsOpen = true"
      >
        <SlidersHorizontal class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Project settings…</span>
      </DropdownMenuItem>

      <DropdownMenuItem @select="editorStore.setSettingsOpen(true)">
        <Settings class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Settings…</span>
        <DropdownMenuShortcut>{{ modKey }}+,</DropdownMenuShortcut>
      </DropdownMenuItem>

      <DropdownMenuSeparator />

      <DropdownMenuItem @select="void filesStore.quitApp(platform)">
        <LogOut class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Quit</span>
        <DropdownMenuShortcut>{{ modKey }}+Q</DropdownMenuShortcut>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
