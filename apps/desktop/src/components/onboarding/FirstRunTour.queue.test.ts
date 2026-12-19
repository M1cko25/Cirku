import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useOnboardingStore } from '@/stores/onboarding'
import { useProjectFilesStore } from '@/stores/projectFiles'
import FirstRunTour from './FirstRunTour.vue'

describe('FirstRunTour queueing', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('waits while the crash-recovery prompt is open, then shows the privacy card', async () => {
    const files = useProjectFilesStore()
    const onboarding = useOnboardingStore()
    files.recoveryPrompt = { savedAt: Date.now() } as unknown as typeof files.recoveryPrompt
    onboarding.restartTour()
    const wrapper = mount(FirstRunTour, { attachTo: document.body })
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    files.recoveryPrompt = null
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull()
    wrapper.unmount()
  })
})
