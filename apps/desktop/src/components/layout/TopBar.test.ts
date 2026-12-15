import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useProjectStore } from '@/stores/project'
import TopBar from './TopBar.vue'

function mountTopBar() {
  return mount(TooltipProvider, {
    slots: { default: TopBar },
  })
}

describe('TopBar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('renames the project inline on Enter and cancels on Esc', async () => {
    const store = useProjectStore()
    const wrapper = mountTopBar()

    expect(wrapper.text()).toContain('Untitled')
    expect(wrapper.text()).toContain('Saved')

    await wrapper.get('button[title="Click to rename project"]').trigger('click')
    const input = wrapper.get<HTMLInputElement>('input[aria-label="Project name"]')
    await input.setValue('Smart Room')
    await input.trigger('keydown.enter')

    expect(store.project.name).toBe('Smart Room')
    expect(wrapper.text()).toContain('Unsaved changes')

    // Start rename and cancel with Esc
    await wrapper.get('button[title="Click to rename project"]').trigger('click')
    const input2 = wrapper.get<HTMLInputElement>('input[aria-label="Project name"]')
    await input2.setValue('Should Not Save')
    await input2.trigger('keydown.esc')

    expect(store.project.name).toBe('Smart Room')
  })

  it('enables undo/redo buttons based on command history', async () => {
    const store = useProjectStore()
    const wrapper = mountTopBar()

    const undoBtn = wrapper.get('button[aria-label="Undo"]')
    const redoBtn = wrapper.get('button[aria-label="Redo"]')
    expect(undoBtn.attributes('disabled')).toBeDefined()
    expect(redoBtn.attributes('disabled')).toBeDefined()

    store.run('rename_project', { name: 'Greenhouse' })
    await wrapper.vm.$nextTick()

    expect(undoBtn.attributes('disabled')).toBeUndefined()
    await undoBtn.trigger('click')
    expect(store.project.name).toBe('Untitled')
    expect(redoBtn.attributes('disabled')).toBeUndefined()
  })
})
