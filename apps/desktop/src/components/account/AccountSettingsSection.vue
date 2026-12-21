<script setup lang="ts">
import { ref, watch } from 'vue'
import { Loader2 } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import { useAuthStore } from '@/stores/auth'
import { useEditorStore } from '@/stores/editor'

/** Settings → Account (Accounts and Cloud v1, section A). */
const platform = usePlatform()
const auth = useAuthStore()
const editorStore = useEditorStore()

const confirmingDelete = ref(false)
const deleting = ref(false)
const deleteError = ref<string | null>(null)

defineProps<{ storageText?: string | null }>()

watch(
  () => editorStore.settingsOpen,
  (open) => {
    if (!open) {
      confirmingDelete.value = false
      deleteError.value = null
    }
  },
)

async function onDelete() {
  deleting.value = true
  deleteError.value = await auth.deleteAccount(platform)
  deleting.value = false
  if (!deleteError.value) confirmingDelete.value = false
}
</script>

<template>
  <section class="flex-1 space-y-3 overflow-y-auto p-4" data-testid="settings-account">
    <template v-if="auth.status === 'unavailable'">
      <p class="text-xs text-cirku-muted">
        Cloud features are not set up in this build. Everything else works offline.
      </p>
    </template>

    <template v-else-if="!auth.isSignedIn">
      <p class="text-xs text-cirku-muted">
        You are not signed in. You can use Cirku without an account.
      </p>
      <Button size="sm" @click="auth.openSignIn()">Sign in</Button>
    </template>

    <template v-else>
      <div class="flex items-center gap-3 rounded-lg border border-cirku-border p-3">
        <div
          class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand text-sm font-semibold text-white"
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
        </div>
        <div class="min-w-0">
          <p class="truncate text-[13px] font-medium text-cirku-text">{{ auth.displayName }}</p>
          <p class="truncate text-xs text-cirku-muted">{{ auth.email }}</p>
        </div>
      </div>

      <div
        v-if="storageText"
        class="flex items-center justify-between rounded-lg border border-cirku-border px-3 py-2 text-xs"
      >
        <span class="text-cirku-muted">Storage used</span>
        <span class="font-medium text-cirku-text" data-testid="account-storage">{{
          storageText
        }}</span>
      </div>

      <div class="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          data-testid="account-sign-out"
          @click="auth.requestSignOut()"
          >Sign out</Button
        >
        <Button
          v-if="!confirmingDelete"
          variant="outline"
          size="sm"
          class="text-status-error"
          @click="confirmingDelete = true"
        >
          Delete account
        </Button>
      </div>

      <div
        v-if="confirmingDelete"
        class="space-y-2 rounded-lg border border-status-error/40 bg-status-error/5 p-3 text-xs"
        role="alert"
      >
        <p class="text-cirku-text">
          Delete your account and everything in your Cirku cloud (projects, versions, share links,
          uploaded parts)? Projects saved on this PC are not touched. This cannot be undone.
        </p>
        <p v-if="deleteError" class="text-status-error">{{ deleteError }}</p>
        <div class="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            :disabled="deleting"
            @click="confirmingDelete = false"
          >
            Cancel
          </Button>
          <Button
            size="sm"
            class="bg-status-error hover:bg-status-error/90"
            :disabled="deleting"
            @click="onDelete"
          >
            <Loader2 v-if="deleting" class="size-3 animate-spin" />
            Delete my account
          </Button>
        </div>
      </div>
    </template>
  </section>
</template>
