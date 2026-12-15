import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey, type Platform } from '@cirku/ui'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useProjectStore } from '@/stores/project'
import { useProjectFilesStore } from '@/stores/projectFiles'
import TopBar from './TopBar.vue'

function mountTopBar(platform: Platform = createMockPlatform()) {
  return mount(TooltipProvider, {
    slots: { default: TopBar },
    global: {
      provide: {
        [PlatformKey as symbol]: platform,
      },
    },
  })
}

describe('TopBar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('renders the File menu trigger and renames the project inline on Enter / cancels on Esc', async () => {
    const store = useProjectStore()
    const wrapper = mountTopBar()

    expect(wrapper.find('button[aria-label="File menu"]').exists()).toBe(true)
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

  it('shows the saved file name and retries saving when clicking "Couldn\'t save"', async () => {
    const writeTextFile = vi
      .fn<Platform['writeTextFile']>()
      .mockRejectedValueOnce(new Error('Permission denied'))
      .mockResolvedValueOnce(undefined)
    const platform = createMockPlatform({
      saveFileDialog: async () => '/Documents/Cirku/greenhouse.cirku',
      writeTextFile,
    })

    const projectStore = useProjectStore()
    const filesStore = useProjectFilesStore()
    const wrapper = mountTopBar(platform)

    projectStore.run('rename_project', { name: 'Greenhouse' })
    await filesStore.saveProject(platform)
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain("Couldn't save")
    const retryBtn = wrapper.findAll('button').find((b) => b.text().includes("Couldn't save"))
    expect(retryBtn).toBeDefined()
    await retryBtn!.trigger('click')
    await vi.waitFor(() => {
      expect(filesStore.saveStatus).toBe('saved')
    })
    expect(wrapper.text()).toContain('greenhouse.cirku')
    expect(wrapper.text()).toContain('Saved')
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
