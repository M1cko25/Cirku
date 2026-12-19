<script setup lang="ts">
import { BookOpen, CircleHelp, MessageSquare, Route } from '@lucide/vue'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useOnboardingStore } from '@/stores/onboarding'
import { usePrivacyStore } from '@/stores/privacy'

/** Help: restart the tour, open the lesson, send feedback (Phase 7 UI v1, section F). */
const onboarding = useOnboardingStore()
const privacy = usePrivacyStore()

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
      <DropdownMenuItem data-testid="help-lesson" @select="onboarding.openLesson()">
        <BookOpen class="size-3.5 shrink-0 text-cirku-muted" />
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
