import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { useCompilerStore } from '@/stores/compiler'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import BottomPanel from './BottomPanel.vue'

function mountPanel() {
  return mount(BottomPanel, {
    global: { provide: { [PlatformKey as symbol]: createMockPlatform() } },
  })
}

const tabLabels = (wrapper: ReturnType<typeof mountPanel>) =>
  wrapper.findAll('[role="tab"]').map((t) => t.text())

describe('BottomPanel (Phase 5 tabs)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('has a Network tab that opens the packet inspector', async () => {
    const editor = useEditorStore()
    const wrapper = mountPanel()
    expect(tabLabels(wrapper)).toContain('Network')
    expect(tabLabels(wrapper)).not.toContain('Terminal')
    editor.openBottomTab('network')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[aria-label="Network packets"]').exists()).toBe(true)
  })

  it('lists Pis in the board picker; a Pi gets main.py, the Python editor and a Terminal tab', async () => {
    const project = useProjectStore()
    const compiler = useCompilerStore()
    const editor = useEditorStore()
    project.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno' })
    project.run('add_part', { id: 'pi-1', partId: 'pi4b', name: 'Pi 4' })
    const wrapper = mountPanel()
    editor.openBottomTab('code')
    await wrapper.vm.$nextTick()

    expect(project.project.files.some((f) => f.path === 'pi-1/main.py')).toBe(true)
    const picker = wrapper.get('select[aria-label="Active board for code and serial"]')
    expect(picker.findAll('option').map((o) => o.text())).toEqual(['Uno', 'Pi 4'])
    expect(wrapper.text()).toContain('Compile')

    await picker.setValue('pi-1')
    expect(compiler.activeBoardId).toBe('pi-1')
    expect(tabLabels(wrapper)).toContain('Terminal')
    expect(tabLabels(wrapper)[0]).toBe('main.py')
    expect(wrapper.text()).toContain('Python · Pi 4 (behavioural)')
    expect(wrapper.text()).not.toContain('Compile')
    const code = wrapper.findComponent({ name: 'PiCodePanel' })
    expect(code.exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'MonacoCodeEditor' }).props('language')).toBe('python')

    editor.openBottomTab('terminal')
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain('Terminal · Pi 4')
  })

  it('offers "Learn more" only for problems the manual explains (10.11)', async () => {
    const editor = useEditorStore()
    editor.setErcProblems([
      { id: 'erc:short_vcc_gnd:n1', severity: 'error', message: 'Short' },
      { id: 'erc:invalid_pin:n2', severity: 'error', message: 'Odd pin' },
    ])
    const wrapper = mountPanel()
    editor.openBottomTab('problems')
    await wrapper.vm.$nextTick()
    const rows = wrapper.findAll('[aria-label="Problems list"] li')
    expect(rows.map((r) => r.find('[data-testid="manual-link"]').exists())).toEqual([true, false])
  })
})
