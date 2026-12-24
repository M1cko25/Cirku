import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey, type Platform } from '@cirku/ui'
import { useEditorStore } from '@/stores/editor'
import { useProjectFilesStore } from '@/stores/projectFiles'
import FileMenu from './FileMenu.vue'

function mountFileMenu(platform: Platform) {
  return mount(FileMenu, {
    attachTo: document.body,
    global: {
      provide: {
        [PlatformKey as symbol]: platform,
      },
    },
  })
}

describe('FileMenu', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = ''
  })

  it('shows Ctrl shortcuts on Windows and disables Show in folder when unsaved', async () => {
    const platform = createMockPlatform({ os: 'windows' })
    const wrapper = mountFileMenu(platform)

    await wrapper.get('button[aria-label="File menu"]').trigger('pointerdown', { button: 0 })
    await wrapper.get('button[aria-label="File menu"]').trigger('keydown', { key: 'Enter' })
    await wrapper.vm.$nextTick()

    const menuText = document.body.textContent ?? ''
    expect(menuText).toContain('New project')
    expect(menuText).toContain('Ctrl+N')
    expect(menuText).toContain('Ctrl+O')
    expect(menuText).toContain('Open recent')
    expect(menuText).toContain('Ctrl+S')
    expect(menuText).toContain('Ctrl+Shift+S')
    expect(menuText).toContain('Show in folder')
    expect(menuText).toContain('Ctrl+Q')

    const showInFolderItem = Array.from(
      document.body.querySelectorAll('[data-slot="dropdown-menu-item"]'),
    ).find((el) => el.textContent?.includes('Show in folder'))
    expect(showInFolderItem?.getAttribute('data-disabled')).toBe('')

    wrapper.unmount()
  })

  it('uses Cmd shortcuts on macOS and enables Show in folder once saved', async () => {
    const platform = createMockPlatform({ os: 'macos' })
    const filesStore = useProjectFilesStore()
    filesStore.currentFilePath = '/Users/mico/Documents/Cirku/demo.cirku'

    const wrapper = mountFileMenu(platform)
    await wrapper.get('button[aria-label="File menu"]').trigger('keydown', { key: 'Enter' })
    await wrapper.vm.$nextTick()

    const menuText = document.body.textContent ?? ''
    expect(menuText).toContain('Cmd+N')
    expect(menuText).toContain('Cmd+O')
    expect(menuText).toContain('Cmd+S')
    expect(menuText).toContain('Cmd+Shift+S')
    expect(menuText).toContain('Cmd+Q')

    const showInFolderItem = Array.from(
      document.body.querySelectorAll('[data-slot="dropdown-menu-item"]'),
    ).find((el) => el.textContent?.includes('Show in folder'))
    expect(showInFolderItem?.getAttribute('data-disabled')).toBeNull()

    wrapper.unmount()
  })

  it('opens Settings, which has no button of its own in the top bar', async () => {
    const editor = useEditorStore()
    const wrapper = mountFileMenu(createMockPlatform({ os: 'windows' }))
    await wrapper.get('button[aria-label="File menu"]').trigger('keydown', { key: 'Enter' })
    await wrapper.vm.$nextTick()

    const settingsItem = Array.from(
      document.body.querySelectorAll<HTMLElement>('[data-slot="dropdown-menu-item"]'),
    ).find((el) => el.textContent?.startsWith('Settings…'))
    expect(settingsItem?.textContent).toContain('Ctrl+,')
    settingsItem!.click()
    await wrapper.vm.$nextTick()
    expect(editor.settingsOpen).toBe(true)

    wrapper.unmount()
  })
})
