<script setup lang="ts">
import { ref, watch } from 'vue'
import { Loader2, Mail } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useAuthStore } from '@/stores/auth'

/** Sign in dialog (Accounts and Cloud v1, section A; step 4.2). */
const platform = usePlatform()
const auth = useAuthStore()

const showEmail = ref(false)
const email = ref('')

watch(
  () => auth.signInOpen,
  (open) => {
    if (open) {
      showEmail.value = false
      email.value = ''
    }
  },
)

function onOpenChange(open: boolean) {
  if (!open) auth.closeSignIn()
}

function onEmailButton() {
  if (!showEmail.value) {
    showEmail.value = true
    return
  }
  void auth.signInWithEmail(platform, email.value)
}
</script>

<template>
  <Dialog :open="auth.signInOpen" @update:open="onOpenChange">
    <DialogContent
      class="sm:max-w-sm border-cirku-border bg-cirku-panel"
      data-testid="sign-in-dialog"
    >
      <DialogHeader class="items-center text-center">
        <div
          class="mb-1 flex size-10 items-center justify-center rounded-lg bg-brand text-white shadow-2xs"
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" class="size-6" fill="none">
            <path
              d="M15.8 7.6A5.6 5.6 0 1 0 15.8 16.4"
              stroke="currentColor"
              stroke-width="2.8"
              stroke-linecap="round"
            />
          </svg>
        </div>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text"
          >Sign in to Cirku</DialogTitle
        >
        <DialogDescription class="text-xs text-cirku-muted">
          Sign in to save projects to the cloud and share them
        </DialogDescription>
      </DialogHeader>

      <!-- Waiting for the browser -->
      <div
        v-if="auth.pending"
        class="flex flex-col items-center gap-3 py-3 text-center"
        role="status"
      >
        <Loader2 class="size-5 animate-spin text-brand" />
        <p class="text-[13px] text-cirku-text">
          <template v-if="auth.pending === 'email' && auth.emailSentTo">
            We sent a sign-in link to <span class="font-medium">{{ auth.emailSentTo }}</span>. Open
            it on this PC to finish signing in.
          </template>
          <template v-else-if="auth.pending === 'email'">Sending the link…</template>
          <template v-else>Finish signing in in your browser…</template>
        </p>
        <Button variant="outline" size="sm" @click="auth.cancelPending()">Cancel</Button>
      </div>

      <!-- Choices -->
      <div v-else class="flex flex-col gap-2">
        <Button
          variant="outline"
          class="w-full justify-center gap-2"
          data-testid="sign-in-github"
          @click="void auth.signInWithProvider(platform, 'github')"
        >
          <svg viewBox="0 0 24 24" class="size-4" fill="currentColor" aria-hidden="true">
            <path
              d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.54-3.88-1.54-.53-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.56-.29-5.25-1.28-5.25-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.7 5.38-5.27 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5Z"
            />
          </svg>
          Continue with GitHub
        </Button>
        <Button
          variant="outline"
          class="w-full justify-center gap-2"
          data-testid="sign-in-google"
          @click="void auth.signInWithProvider(platform, 'google')"
        >
          <svg viewBox="0 0 24 24" class="size-4" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.7Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.9-3c-1.1.7-2.4 1.2-4 1.2-3.1 0-5.7-2.1-6.6-4.9H1.4v3.1A12 12 0 0 0 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.4 14.4a7.2 7.2 0 0 1 0-4.7V6.6H1.4a12 12 0 0 0 0 10.9l4-3.1Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.8c1.7 0 3.3.6 4.5 1.8l3.4-3.4A12 12 0 0 0 1.4 6.6l4 3.1C6.3 6.9 8.9 4.8 12 4.8Z"
            />
          </svg>
          Continue with Google
        </Button>
        <form class="flex flex-col gap-2" @submit.prevent="onEmailButton">
          <Button
            :variant="showEmail ? 'default' : 'outline'"
            type="submit"
            class="w-full justify-center gap-2"
            data-testid="sign-in-email"
          >
            <Mail class="size-4" />
            Email me a sign-in link
          </Button>
          <input
            v-if="showEmail"
            v-model="email"
            type="email"
            autocomplete="email"
            placeholder="you@example.com"
            aria-label="Email address"
            data-testid="sign-in-email-input"
            class="h-8 w-full rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-[13px] text-cirku-text outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            autofocus
          />
        </form>
      </div>

      <p v-if="auth.error" class="text-center text-xs text-status-error" role="alert">
        {{ auth.error }}
      </p>
      <p class="text-center text-[11px] text-cirku-muted">You can use Cirku without an account.</p>
    </DialogContent>
  </Dialog>
</template>
