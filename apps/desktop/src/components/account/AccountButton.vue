<script setup lang="ts">
import { CloudDownload, LogOut, Puzzle, Settings } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useAuthStore } from '@/stores/auth'
import { useCloudPartsStore } from '@/stores/cloudParts'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useEditorStore } from '@/stores/editor'

/** Top bar, right side: Sign in (signed out) or the avatar menu (signed in). Step 4.2. */
const platform = usePlatform()
const auth = useAuthStore()
const editorStore = useEditorStore()
const cloud = useCloudSyncStore()
const cloudParts = useCloudPartsStore()

function showMyParts() {
  if (editorStore.activeLeftTab !== 'parts' || editorStore.leftCollapsed) {
    editorStore.selectLeftTab('parts')
  }
  cloudParts.focusMyParts()
}
</script>

<template>
  <template v-if="auth.status === 'signed-out'">
    <button
      type="button"
      data-testid="top-bar-sign-in"
      class="inline-flex h-7.5 items-center rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle"
      @click="auth.openSignIn()"
    >
      Sign in
    </button>
  </template>

  <DropdownMenu v-else-if="auth.status === 'signed-in'">
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        aria-label="Account menu"
        data-testid="top-bar-avatar"
        class="inline-flex size-7.5 items-center justify-center overflow-hidden rounded-full bg-brand text-[11px] font-semibold text-white ring-offset-1 transition-shadow hover:ring-2 hover:ring-brand/30 data-[state=open]:ring-2 data-[state=open]:ring-brand/40"
      >
        <img
          v-if="auth.avatarSrc"
          :src="auth.avatarSrc"
          alt=""
          class="size-full object-cover"
          referrerpolicy="no-referrer"
          crossorigin="anonymous"
          @error="auth.markAvatarBroken()"
        />
        <span v-else>{{ auth.initials }}</span>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-60">
      <div class="px-2 py-1.5">
        <p class="truncate text-[13px] font-medium text-cirku-text">{{ auth.displayName }}</p>
        <p class="truncate text-[11px] text-cirku-muted">{{ auth.email }}</p>
      </div>
      <DropdownMenuSeparator />
      <DropdownMenuItem @select="cloud.openFromCloudDialog(platform)">
        <CloudDownload class="size-3.5 shrink-0 text-cirku-muted" />
        <span>My cloud projects</span>
      </DropdownMenuItem>
      <DropdownMenuItem @select="showMyParts">
        <Puzzle class="size-3.5 shrink-0 text-cirku-muted" />
        <span>My parts (cloud)</span>
      </DropdownMenuItem>
      <DropdownMenuItem @select="editorStore.setSettingsOpen(true, 'account')">
        <Settings class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Settings → Account</span>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem data-testid="sign-out" @select="auth.requestSignOut()">
        <LogOut class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Sign out</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
