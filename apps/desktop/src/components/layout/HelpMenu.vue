<script setup lang="ts">
import {
  ArrowUpRight,
  BookOpen,
  CircleHelp,
  GraduationCap,
  MessageSquare,
  Route,
} from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MANUAL_PAGES, manualUrl } from '@/services/manual'
import { useOnboardingStore } from '@/stores/onboarding'
import { usePrivacyStore } from '@/stores/privacy'

/** Help: the manual, the lesson, the tour, feedback (Phase 7 UI v1 section F, Links to the Manual v1). */
const onboarding = useOnboardingStore()
const privacy = usePrivacyStore()
const platform = usePlatform()

function openFeedback() {
  onboarding.feedbackOpen = true
  privacy.track('feedback_opened')
}
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        aria-label="Help"
        data-testid="top-bar-help"
        class="inline-flex h-7.5 items-center gap-1.5 rounded-md px-2 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle data-[state=open]:bg-cirku-subtle"
      >
        <CircleHelp class="size-3.5" />
        Help
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-60">
      <DropdownMenuItem
        data-testid="help-documentation"
        title="Opens the manual in your browser"
        @select="void platform.openExternalUrl(manualUrl(MANUAL_PAGES.start))"
      >
        <BookOpen class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Documentation</span>
        <ArrowUpRight class="ml-auto size-3.5 shrink-0 text-cirku-muted" aria-hidden="true" />
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem data-testid="help-lesson" @select="onboarding.openLesson()">
        <GraduationCap class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Build a smart room in 15 minutes</span>
      </DropdownMenuItem>
      <DropdownMenuItem data-testid="help-tour" @select="onboarding.restartTour()">
        <Route class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Restart the tour</span>
      </DropdownMenuItem>
      <DropdownMenuItem data-testid="help-feedback" @select="openFeedback()">
        <MessageSquare class="size-3.5 shrink-0 text-cirku-muted" />
        <span>Send feedback…</span>
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
