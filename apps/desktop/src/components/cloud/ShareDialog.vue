<script setup lang="ts">
import { computed } from 'vue'
import { Check, Copy, Link2, Loader2 } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { shareUrl } from '@/services/cloud/shareService'
import { useMarketStore } from '@/stores/market'
import { useProjectStore } from '@/stores/project'
import { useShareStore } from '@/stores/share'

/** Share dialog (Accounts and Cloud v1, section C; step 4.5). */
const platform = usePlatform()
const share = useShareStore()
const market = useMarketStore()
const projectStore = useProjectStore()

const link = computed(() => (share.slug ? shareUrl(share.slug) : ''))

function publish() {
  share.dialogOpen = false
  market.openPublish(platform)
}

function selectAll(event: FocusEvent) {
  ;(event.target as HTMLInputElement).select()
}
</script>

<template>
  <Dialog :open="share.dialogOpen" @update:open="(open: boolean) => (share.dialogOpen = open)">
    <DialogContent
      class="sm:max-w-md border-cirku-border bg-cirku-panel"
      data-testid="share-dialog"
    >
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2 text-[15px] font-semibold text-cirku-text">
          <Link2 class="size-4 shrink-0 text-brand" aria-hidden="true" />
          Share “{{ projectStore.project.name }}”
        </DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          Anyone with the link can view and remix. They can't change your project.
        </DialogDescription>
      </DialogHeader>

      <div
        v-if="share.preparing"
        class="flex items-center gap-2 py-2 text-xs text-cirku-muted"
        role="status"
      >
        <Loader2 class="size-3.5 animate-spin text-brand" />
        {{ share.step ?? 'Preparing…' }}
      </div>

      <template v-else-if="share.slug">
        <div class="flex items-center gap-2">
          <input
            :value="link"
            readonly
            aria-label="Share link"
            data-testid="share-link"
            :class="[
              'h-8 min-w-0 flex-1 rounded-md border border-cirku-border bg-cirku-subtle/50 px-2.5 font-mono text-xs outline-none',
              share.enabled ? 'text-cirku-text' : 'text-cirku-muted line-through',
            ]"
            @focus="selectAll"
          />
          <Button
            size="sm"
            :disabled="!share.enabled"
            data-testid="share-copy"
            @click="void share.copyLink()"
          >
            <Check v-if="share.copied" class="size-3.5" />
            <Copy v-else class="size-3.5" />
            {{ share.copied ? 'Copied' : 'Copy link' }}
          </Button>
        </div>
        <div
          class="flex items-center justify-between gap-3 rounded-lg border border-cirku-border px-3 py-2"
        >
          <span class="text-[13px] text-cirku-text"
            >Link sharing {{ share.enabled ? 'on' : 'off' }}</span
          >
          <Switch
            :model-value="share.enabled"
            aria-label="Link sharing"
            data-testid="share-enabled"
            @update:model-value="(v: boolean) => void share.setEnabled(platform, v)"
          />
        </div>
        <p v-if="!share.enabled" class="text-[11px] text-cirku-muted">
          The link is off: people who open it see “This share link was switched off”.
        </p>
        <p
          v-else-if="share.runProblem"
          class="text-[11px] text-cirku-muted"
          data-testid="share-run-problem"
        >
          People can look at this project but not run it on the web page: {{ share.runProblem }}
        </p>
      </template>

      <p v-if="share.error" class="text-xs text-status-error" role="alert">{{ share.error }}</p>
      <div v-if="share.needsVersionChoice && !share.preparing">
        <Button
          size="sm"
          variant="outline"
          data-testid="share-choose-version"
          @click="share.retryAfterConflict(platform)"
        >
          Choose a version
        </Button>
      </div>
      <p v-if="market.available" class="border-t border-cirku-border pt-3 text-xs text-cirku-muted">
        Want everyone to find it?
        <button type="button" class="font-semibold text-brand hover:underline" @click="publish">
          Publish to marketplace…
        </button>
      </p>
    </DialogContent>
  </Dialog>
</template>
