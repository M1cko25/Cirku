<script setup lang="ts">
import { ArrowUpRight } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { manualUrl } from '@/services/manual'

/** "Learn more": opens a page of the manual in the user's own browser (Links to the Manual v1). */
const props = defineProps<{
  /** From `services/manual.ts`. */
  path: string
  /** What the page is about, for screen readers. */
  about?: string
}>()
const platform = usePlatform()
</script>

<template>
  <button
    type="button"
    data-testid="manual-link"
    :aria-label="props.about ? `Learn more about ${props.about}` : undefined"
    title="Opens the manual in your browser"
    class="inline-flex shrink-0 items-center gap-0.5 rounded text-[11px] font-medium text-cirku-muted transition-colors hover:text-brand focus-visible:text-brand"
    @click="void platform.openExternalUrl(manualUrl(props.path))"
  >
    Learn more
    <ArrowUpRight class="size-3" aria-hidden="true" />
  </button>
</template>
