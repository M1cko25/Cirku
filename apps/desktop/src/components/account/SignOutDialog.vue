<script setup lang="ts">
import { computed } from 'vue'
import { TriangleAlert } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { useAuthStore } from '@/stores/auth'
import { useCloudSyncStore } from '@/stores/cloudSync'

/** "Sign out of Cirku?" (Accounts and Cloud v1, section A). Opened by both Sign out entry points. */
const platform = usePlatform()
const auth = useAuthStore()
const cloud = useCloudSyncStore()

const unsyncedLine = computed(() => {
  const n = cloud.unsyncedChanges
  if (n <= 0) return null
  return n === 1
    ? '1 change hasn’t synced to the cloud yet. Sign out anyway?'
    : `${n} changes haven’t synced to the cloud yet. Sign out anyway?`
})

function onOpenChange(open: boolean) {
  if (!open) auth.cancelSignOut()
}
</script>

<template>
  <AlertDialog :open="auth.signOutConfirmOpen" @update:open="onOpenChange">
    <AlertDialogContent
      class="gap-3 border-cirku-border bg-cirku-panel sm:max-w-sm"
      data-testid="sign-out-dialog"
    >
      <AlertDialogHeader>
        <AlertDialogTitle class="text-[15px] font-semibold text-cirku-text">
          Sign out of Cirku?
        </AlertDialogTitle>
        <AlertDialogDescription class="text-xs text-cirku-muted">
          Your projects stay on this PC. Cloud sync stops until you sign in again.
        </AlertDialogDescription>
      </AlertDialogHeader>
      <p
        v-if="unsyncedLine"
        role="status"
        data-testid="sign-out-unsynced"
        class="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-100 px-2.5 py-2 text-xs text-amber-950"
      >
        <TriangleAlert class="mt-px size-3.5 shrink-0" aria-hidden="true" />
        <span>{{ unsyncedLine }}</span>
      </p>
      <AlertDialogFooter>
        <AlertDialogCancel class="h-8 text-xs" data-testid="sign-out-cancel"
          >Cancel</AlertDialogCancel
        >
        <AlertDialogAction
          class="h-8 bg-status-error text-xs text-white hover:bg-status-error/90"
          data-testid="sign-out-confirm"
          @click="void auth.confirmSignOut(platform)"
        >
          Sign out
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
