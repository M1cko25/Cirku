<script setup lang="ts">
import { Check, X } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { LESSON_STEPS, LESSON_TITLE } from '@/services/onboarding/content'
import { useOnboardingStore } from '@/stores/onboarding'
import { useProjectFilesStore } from '@/stores/projectFiles'

/** "Build a smart room in 15 minutes": a side panel with checkable steps (section F). */
const onboarding = useOnboardingStore()
const filesStore = useProjectFilesStore()
const platform = usePlatform()
</script>

<template>
  <aside
    v-if="onboarding.lessonOpen"
    aria-label="Lesson"
    data-testid="lesson-panel"
    class="fixed top-14 right-3 bottom-10 z-40 flex w-72 flex-col overflow-hidden rounded-lg border border-cirku-border bg-cirku-panel shadow-xl"
  >
    <header class="flex items-start justify-between gap-2 border-b border-cirku-border px-3 py-2.5">
      <div class="min-w-0">
        <h2 class="text-[13px] font-semibold text-cirku-text">{{ LESSON_TITLE }}</h2>
        <p class="text-[11px] text-cirku-muted">
          {{ onboarding.lessonDone }} of {{ LESSON_STEPS.length }} done
        </p>
      </div>
      <button
        type="button"
        aria-label="Close lesson"
        class="rounded p-1 text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text"
        @click="onboarding.closeLesson()"
      >
        <X class="size-3.5" />
      </button>
    </header>

    <ol class="flex-1 space-y-1 overflow-y-auto p-2">
      <li v-for="(step, i) in LESSON_STEPS" :key="step.id">
        <button
          type="button"
          role="checkbox"
          :aria-checked="onboarding.lessonChecked.includes(step.id)"
          :data-testid="`lesson-step-${step.id}`"
          class="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-cirku-subtle"
          @click="onboarding.toggleLessonStep(step.id)"
        >
          <span
            :class="[
              'mt-0.5 flex size-4 shrink-0 items-center justify-center rounded border',
              onboarding.lessonChecked.includes(step.id)
                ? 'border-brand bg-brand text-white'
                : 'border-cirku-border-strong',
            ]"
            aria-hidden="true"
          >
            <Check v-if="onboarding.lessonChecked.includes(step.id)" class="size-3" />
          </span>
          <span class="min-w-0">
            <span
              :class="[
                'block text-xs font-medium',
                onboarding.lessonChecked.includes(step.id)
                  ? 'text-cirku-muted line-through'
                  : 'text-cirku-text',
              ]"
            >
              {{ i + 1 }}. {{ step.title }}
            </span>
            <span class="block text-[11px] leading-snug text-cirku-muted">{{ step.detail }}</span>
          </span>
        </button>
      </li>
    </ol>

    <footer class="flex items-center justify-between gap-2 border-t border-cirku-border px-3 py-2">
      <button
        type="button"
        class="text-[11px] text-cirku-muted hover:text-cirku-text"
        @click="onboarding.resetLesson()"
      >
        Start over
      </button>
      <button
        type="button"
        class="text-[11px] font-medium text-brand hover:underline"
        @click="void filesStore.newProjectFromTemplate(platform, 'smart-room')"
      >
        Open the finished project
      </button>
    </footer>
  </aside>
</template>
