import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey, type Platform } from '@cirku/ui'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useEditorStore } from '@/stores/editor'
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

  it('opens Settings from the top-bar Settings button', async () => {
    const editor = useEditorStore()
    const wrapper = mountTopBar()
    await wrapper.get('[data-testid="top-bar-settings"]').trigger('click')
    expect(editor.settingsOpen).toBe(true)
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

  it('steps, changes speed, locks undo while paused, and unlocks on Stop', async () => {
    const store = useProjectStore()
    store.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
    const wrapper = mountTopBar()

    const stepBtn = wrapper.get('button[aria-label="Step simulation"]')
    const stopBtn = wrapper.get('button[aria-label="Stop simulation"]')
    const undoBtn = wrapper.get('button[aria-label="Undo"]')
    const speedSelect = wrapper.get<HTMLSelectElement>('select[aria-label="Simulation speed"]')

    expect(stopBtn.attributes('disabled')).toBeDefined()
    expect(undoBtn.attributes('disabled')).toBeUndefined()

    await speedSelect.setValue('2')
    await stepBtn.trigger('click')
    await vi.waitFor(() => {
      expect(wrapper.get('[aria-label="Simulation clock"]').text()).toBe('00:00.001')
    })

    // Editing / undo locked while simulation is paused
    expect(stopBtn.attributes('disabled')).toBeUndefined()
    expect(undoBtn.attributes('disabled')).toBeDefined()

    // Stop resets clock and unlocks undo
    await stopBtn.trigger('click')
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[aria-label="Simulation clock"]').text()).toBe('00:00.000')
    expect(undoBtn.attributes('disabled')).toBeUndefined()
  })

  it('offers 3D, Breadboard, Split and Dashboard in the view switch', async () => {
    const editorStore = useEditorStore()
    const wrapper = mountTopBar()
    const group = wrapper.get('[aria-label="Viewport view mode"]')
    expect(group.findAll('button').map((b) => b.text())).toEqual([
      '3D',
      'Breadboard',
      'Split',
      'Dashboard',
    ])
    await group.findAll('button')[3]!.trigger('click')
    expect(editorStore.viewMode).toBe('dashboard')
  })
})
