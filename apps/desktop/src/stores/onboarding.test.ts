import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { TOUR_STEPS } from '@/services/onboarding/content'
import { useOnboardingStore } from './onboarding'
import { usePrivacyStore } from './privacy'

beforeEach(() => {
  localStorage.clear()
  setActivePinia(createPinia())
})

describe('onboarding store', () => {
  it('starts the tour on first run only, at the privacy card', () => {
    const s = useOnboardingStore()
    s.startIfFirstRun()
    expect(s.tourStep).toBe(-1)
    s.finishTour(true)
    s.startIfFirstRun()
    expect(s.tourStep).toBeNull()
    setActivePinia(createPinia())
    const again = useOnboardingStore()
    again.startIfFirstRun()
    expect(again.tourStep).toBeNull() // remembered
  })

  it('walks 5 tips then finishes; skipping keeps both privacy switches off but answered', () => {
    const s = useOnboardingStore()
    const p = usePrivacyStore()
    s.restartTour()
    for (let i = 0; i < TOUR_STEPS.length + 1; i++) s.nextTourStep() // privacy card + 5 tips
    expect(s.tourStep).toBeNull()
    expect(p.choice).toEqual({ asked: true, crashReports: false, usageStats: false })
  })

  it('the privacy answer keeps what was chosen and Help can restart the tour', () => {
    const s = useOnboardingStore()
    const p = usePrivacyStore()
    s.startIfFirstRun()
    p.answerFirstLaunch({ crashReports: true, usageStats: false })
    s.finishTour(true)
    expect(p.choice).toEqual({ asked: true, crashReports: true, usageStats: false })
    s.restartTour()
    expect(s.tourStep).toBe(-1)
  })

  it('lesson steps check, persist and reset', () => {
    const s = useOnboardingStore()
    s.toggleLessonStep('new')
    s.toggleLessonStep('board')
    s.toggleLessonStep('new')
    expect(s.lessonChecked).toEqual(['board'])
    setActivePinia(createPinia())
    expect(useOnboardingStore().lessonChecked).toEqual(['board'])
    useOnboardingStore().resetLesson()
    expect(useOnboardingStore().lessonDone).toBe(0)
  })
})
