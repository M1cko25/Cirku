import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { LESSON_STEPS, TOUR_STEPS } from '@/services/onboarding/content'
import { loadOnboarding, saveOnboarding } from '@/services/onboarding/storage'
import { usePrivacyStore } from '@/stores/privacy'

/**
 * First-run tour (privacy card, then 5 tips), the "Build a smart room in 15 minutes" lesson panel
 * and the feedback form. Restartable from Help (Phase 7 UI v1, section F; ADR-069).
 */
export const useOnboardingStore = defineStore('onboarding', () => {
  const saved = loadOnboarding()
  const tourDone = ref(saved.tourDone)
  /** -1 = privacy card, 0..4 = tips, null = tour closed. */
  const tourStep = ref<number | null>(null)
  const lessonOpen = ref(false)
  const lessonChecked = ref<string[]>([...saved.lessonChecked])
  const feedbackOpen = ref(false)

  const tourRunning = computed(() => tourStep.value !== null)
  const lessonDone = computed(() => lessonChecked.value.length)

  function persist() {
    saveOnboarding({ tourDone: tourDone.value, lessonChecked: lessonChecked.value })
  }

  /** Called once when the editor opens; starts the tour only on a first launch. */
  function startIfFirstRun() {
    if (!tourDone.value && tourStep.value === null) tourStep.value = -1
  }

  function restartTour() {
    tourStep.value = -1
  }

  function nextTourStep() {
    if (tourStep.value === null) return
    if (tourStep.value >= TOUR_STEPS.length - 1) finishTour(false)
    else tourStep.value += 1
  }

  function finishTour(skipped: boolean) {
    // Skipping on the privacy card leaves both switches off but counts as answered.
    const privacy = usePrivacyStore()
    if (!privacy.choice.asked) privacy.update({})
    tourStep.value = null
    tourDone.value = true
    persist()
    if (!skipped) privacy.track('tour_finished')
  }

  function toggleLessonStep(id: string) {
    const i = lessonChecked.value.indexOf(id)
    if (i >= 0) lessonChecked.value.splice(i, 1)
    else lessonChecked.value.push(id)
    persist()
    if (lessonChecked.value.length === LESSON_STEPS.length)
      usePrivacyStore().track('lesson_finished')
  }

  function resetLesson() {
    lessonChecked.value = []
    persist()
  }

  return {
    tourDone,
    tourStep,
    tourRunning,
    lessonOpen,
    lessonChecked,
    lessonDone,
    feedbackOpen,
    startIfFirstRun,
    restartTour,
    nextTourStep,
    finishTour,
    toggleLessonStep,
    resetLesson,
    openLesson: () => (lessonOpen.value = true),
    closeLesson: () => (lessonOpen.value = false),
  }
})
