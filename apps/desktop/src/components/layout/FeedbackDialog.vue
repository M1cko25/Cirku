<script setup lang="ts">
import { computed, ref, watch } from 'vue'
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
import { Input } from '@/components/ui/input'
import {
  FEEDBACK_EMAIL,
  githubIssueUrl,
  isValidEmail,
  mailtoUrl,
  type FeedbackDraft,
} from '@/services/feedback'
import { captureViewportThumbnail } from '@/services/viewportCapture'
import { useOnboardingStore } from '@/stores/onboarding'

/**
 * Send feedback (step 7.5): message, optional screenshot, optional email. There is no server:
 * it opens a prefilled GitHub issue (or an email when an address is set).
 */
const platform = usePlatform()
const onboarding = useOnboardingStore()
const message = ref('')
const email = ref('')
const note = ref('')
const version = ref('')
const hasEmailTarget = FEEDBACK_EMAIL !== ''

watch(
  () => onboarding.feedbackOpen,
  (open) => {
    if (open) {
      note.value = ''
      void platform
        .appVersion()
        .then((v) => (version.value = v))
        .catch(() => undefined)
    }
  },
)

const draft = computed<FeedbackDraft>(() => ({
  message: message.value,
  email: email.value,
  appVersion: version.value || 'unknown',
  os: typeof navigator === 'undefined' ? 'unknown' : navigator.platform || 'unknown',
}))
const canSend = computed(() => message.value.trim().length > 0 && isValidEmail(email.value))

function close() {
  onboarding.feedbackOpen = false
}

async function sendIssue() {
  await platform.openExternalUrl(githubIssueUrl(draft.value))
  message.value = ''
  close()
}

async function sendMail() {
  const url = mailtoUrl(draft.value)
  if (url) await platform.openExternalUrl(url)
  close()
}

/** A screenshot cannot ride in a URL: save it and attach it to the issue by hand. */
async function saveScreenshot() {
  const blob = await captureViewportThumbnail()
  if (!blob) {
    note.value = 'The 3D view is not available to capture right now.'
    return
  }
  const path = await platform.saveFileDialog({
    defaultPath: 'cirku-screenshot.png',
    filters: [{ name: 'PNG image', extensions: ['png'] }],
  })
  if (!path) return
  await platform.writeBinaryFile(path, new Uint8Array(await blob.arrayBuffer()))
  note.value = 'Saved. Drag the picture into the GitHub issue after it opens.'
}
</script>

<template>
  <Dialog :open="onboarding.feedbackOpen" @update:open="(open: boolean) => !open && close()">
    <DialogContent
      class="border-cirku-border bg-cirku-panel sm:max-w-md"
      data-testid="feedback-dialog"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">Send feedback</DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          Nothing is sent from here. Your message opens as a GitHub issue (or an email) that you
          review and send yourself.
        </DialogDescription>
      </DialogHeader>

      <label class="block space-y-1">
        <span class="text-xs font-medium text-cirku-text">Message</span>
        <textarea
          v-model="message"
          rows="5"
          data-testid="feedback-message"
          class="w-full resize-none rounded-md border border-cirku-border bg-cirku-panel px-2.5 py-2 text-[13px] text-cirku-text outline-none focus:border-brand"
          placeholder="What happened, or what would you like Cirku to do?"
        />
      </label>
      <label class="block space-y-1">
        <span class="text-xs font-medium text-cirku-text">
          Email
          <span class="font-normal text-cirku-muted">(optional, only if you want a reply)</span>
        </span>
        <Input v-model="email" type="email" data-testid="feedback-email" class="h-8 text-[13px]" />
      </label>
      <div class="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          data-testid="feedback-screenshot"
          @click="void saveScreenshot()"
        >
          Save a screenshot…
        </Button>
        <span v-if="note" class="text-[11px] text-cirku-muted">{{ note }}</span>
      </div>

      <DialogFooter class="gap-2 sm:justify-end">
        <Button variant="outline" size="sm" @click="close">Cancel</Button>
        <Button
          v-if="hasEmailTarget"
          variant="outline"
          size="sm"
          :disabled="!canSend"
          @click="void sendMail()"
        >
          Email instead
        </Button>
        <Button
          size="sm"
          :disabled="!canSend"
          data-testid="feedback-send"
          @click="void sendIssue()"
        >
          Open GitHub issue
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
