import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { PI_PACKAGES_CONSENT_KEY, usePiPackagesStore } from './piPackages'

describe('Pi packages consent (9.4)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.removeItem(PI_PACKAGES_CONSENT_KEY)
  })

  it('needs no question when a script imports nothing special', async () => {
    expect(await usePiPackagesStore().ask([])).toBe(true)
  })

  it('asks once for numpy + OpenCV with the size, remembers a yes', async () => {
    const store = usePiPackagesStore()
    const first = store.ask(['numpy', 'opencv-python'])
    expect(store.prompt).toMatchObject({ names: ['numpy', 'opencv-python'], approxMb: 14 })
    store.answer(true)
    expect(await first).toBe(true)
    expect(store.prompt).toBeNull()
    expect(await store.ask(['numpy'])).toBe(true) // no second question
    expect(store.prompt).toBeNull()
  })

  it('does not remember a no', async () => {
    const store = usePiPackagesStore()
    const p = store.ask(['numpy'])
    store.answer(false)
    expect(await p).toBe(false)
    expect(store.hasConsent()).toBe(false)
  })
})
