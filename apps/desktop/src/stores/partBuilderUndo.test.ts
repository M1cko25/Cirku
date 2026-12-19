import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@cirku/scene', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  buildPartSpecInWorker: vi.fn(() => new Promise(() => {})),
}))

import { usePartBuilderStore } from './partBuilder'

async function openBlank() {
  const b = usePartBuilderStore()
  await b.open({ kind: 'blank' })
  await nextTick()
  return b
}

describe('part builder undo (7.13)', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('a typed change is one undo step, redo brings it back', async () => {
    const b = await openBlank()
    const w = b.draft!.spec.body.widthMm
    b.draft!.spec.body.widthMm = w + 5
    await nextTick()
    expect(b.canUndo).toBe(true)
    b.undo()
    await nextTick()
    expect(b.draft!.spec.body.widthMm).toBe(w)
    b.redo()
    await nextTick()
    expect(b.draft!.spec.body.widthMm).toBe(w + 5)
  })

  it('a whole gesture (many changes) is one undo step', async () => {
    const b = await openBlank()
    const w = b.draft!.spec.body.widthMm
    b.beginGesture()
    for (let i = 1; i <= 5; i++) {
      b.draft!.spec.body.widthMm = w + i * 0.1
      await nextTick()
    }
    b.endGesture()
    await nextTick()
    await nextTick()
    b.undo()
    await nextTick()
    expect(b.draft!.spec.body.widthMm).toBe(w)
    expect(b.canUndo).toBe(false)
  })

  it('a gesture that changes nothing adds no step', async () => {
    const b = await openBlank()
    b.beginGesture()
    b.endGesture()
    await nextTick()
    await nextTick()
    expect(b.canUndo).toBe(false)
  })

  it('pins table edits (add, label, remove) are undoable', async () => {
    const b = await openBlank()
    const before = b.draft!.pins.length
    b.addPin()
    await nextTick()
    expect(b.draft!.pins.length).toBe(before + 1)
    b.updatePin(before, { label: 'Signal out' })
    await nextTick()
    b.removePin(before)
    await nextTick()
    expect(b.draft!.pins.length).toBe(before)
    b.undo()
    await nextTick()
    expect(b.draft!.pins[before]?.label).toBe('Signal out')
    b.undo()
    await nextTick()
    expect(b.draft!.pins[before]?.label).toBe(`P${before + 1}`)
    b.undo()
    await nextTick()
    expect(b.draft!.pins.length).toBe(before)
    b.redo()
    await nextTick()
    expect(b.draft!.pins.length).toBe(before + 1)
  })
})
