import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { useNumberScrub } from './useNumberScrub'

async function setup() {
  const start = vi.fn()
  const end = vi.fn()
  const changes: string[] = []
  const Comp = defineComponent({
    setup() {
      const root = ref<HTMLElement | null>(null)
      useNumberScrub(root, { onGestureStart: start, onGestureEnd: end })
      return () =>
        h('div', { ref: root }, [
          h('label', [
            h('span', 'X mm'),
            h('input', {
              type: 'number',
              value: '1',
              onChange: (e: Event) => changes.push((e.target as HTMLInputElement).value),
            }),
          ]),
          h('label', [
            h('span', 'Rotate °'),
            h('input', {
              type: 'number',
              value: '0',
              onChange: (e: Event) => changes.push((e.target as HTMLInputElement).value),
            }),
          ]),
        ])
    },
  })
  const wrapper = mount(Comp, { attachTo: document.body })
  await nextTick()
  return { wrapper, start, end, changes }
}

describe('useNumberScrub', () => {
  afterEach(() => vi.useRealTimers())

  it('wheel changes the value, blocks page scroll and is one gesture', async () => {
    vi.useFakeTimers()
    const { wrapper, start, end, changes } = await setup()
    const input = wrapper.find('input').element
    const ev = new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true })
    input.dispatchEvent(ev)
    input.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }))
    expect(ev.defaultPrevented).toBe(true)
    expect(changes).toEqual(['1.1', '1.2'])
    expect(start).toHaveBeenCalledTimes(1)
    expect(end).not.toHaveBeenCalled()
    vi.advanceTimersByTime(400)
    expect(end).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('Shift is fine, Ctrl is coarse, rotation steps by 15', async () => {
    const { wrapper, changes } = await setup()
    const [x, rot] = wrapper.findAll('input').map((w) => w.element)
    x!.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, shiftKey: true, bubbles: true }))
    x!.dispatchEvent(new WheelEvent('wheel', { deltaY: -1, ctrlKey: true, bubbles: true }))
    rot!.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true }))
    expect(changes).toEqual(['1.01', '2.01', '-15'])
    wrapper.unmount()
  })

  it('dragging the label changes the value and ends with the pointer', async () => {
    const { wrapper, start, end, changes } = await setup()
    const span = wrapper.find('span').element
    const fire = (type: string, x: number) => {
      const e = new MouseEvent(type, { clientX: x, bubbles: true, button: 0 })
      Object.defineProperty(e, 'pointerId', { value: 1 })
      span.dispatchEvent(e)
    }
    fire('pointerdown', 100)
    fire('pointermove', 116) // 16 px = 2 steps of 0.1
    fire('pointerup', 116)
    expect(start).toHaveBeenCalledTimes(1)
    expect(end).toHaveBeenCalledTimes(1)
    expect(changes).toEqual(['1.2'])
    wrapper.unmount()
  })
})
