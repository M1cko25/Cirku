import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { DEFAULT_PI_MAIN, piMainFile } from '@/services/piFiles'
import { useProjectStore } from '@/stores/project'
import PiCodePanel from './PiCodePanel.vue'

function setup() {
  const store = useProjectStore()
  store.run('add_part', { id: 'pi-1', partId: 'pi4b', name: 'Pi 4' })
  store.ensureDeviceSketch('pi-1', 'python', piMainFile('pi-1'), DEFAULT_PI_MAIN)
  store.setFileContent('pi-1/.local/lib/python3/site-packages/x.py', '')
  const wrapper = mount(PiCodePanel, { props: { piId: 'pi-1' } })
  const names = () => wrapper.findAll('[data-file]').map((el) => el.attributes('data-file'))
  const paths = () => store.project.files.map((f) => f.path)
  return { store, wrapper, names, paths }
}

describe('PiCodePanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('lists main.py (hidden files left out) and edits it as Python', () => {
    const { wrapper, names } = setup()
    expect(names()).toEqual(['main.py'])
    const editor = wrapper.findComponent({ name: 'MonacoCodeEditor' })
    expect(editor.props('language')).toBe('python')
    expect(editor.props('modelValue')).toBe(DEFAULT_PI_MAIN)
    expect(wrapper.find('button[aria-label="Delete main.py"]').exists()).toBe(false)
    expect(wrapper.find('button[aria-label="Rename main.py"]').exists()).toBe(false)
  })

  it('adds, renames and deletes files', async () => {
    const { wrapper, names, paths, store } = setup()

    await wrapper.get('button[aria-label="New file"]').trigger('click')
    await wrapper.get('input[aria-label="New file name"]').setValue('sensor.py')
    await wrapper.get('input[aria-label="New file name"]').trigger('submit')
    expect(paths()).toContain('pi-1/sensor.py')
    expect(names()).toEqual(['main.py', 'sensor.py'])
    // The new file is selected in the editor
    expect(wrapper.findComponent({ name: 'MonacoCodeEditor' }).props('modelValue')).toBe('')

    await wrapper.get('button[aria-label="New file"]').trigger('click')
    await wrapper.get('input[aria-label="New file name"]').setValue('sensor.py')
    await wrapper.get('input[aria-label="New file name"]').trigger('submit')
    expect(wrapper.get('[role="alert"]').text()).toContain('already exists')
    await wrapper.get('input[aria-label="New file name"]').trigger('keydown', { key: 'Escape' })

    await wrapper.get('button[aria-label="Rename sensor.py"]').trigger('click')
    await wrapper.get('input[aria-label="Rename file"]').setValue('lib/dht.py')
    await wrapper.get('input[aria-label="Rename file"]').trigger('submit')
    expect(paths()).toContain('pi-1/lib/dht.py')
    expect(paths()).not.toContain('pi-1/sensor.py')

    await wrapper.get('button[aria-label="Delete lib/dht.py"]').trigger('click')
    expect(paths()).not.toContain('pi-1/lib/dht.py')
    expect(names()).toEqual(['main.py'])

    // Each step is one undoable command
    store.undo()
    expect(paths()).toContain('pi-1/lib/dht.py')
  })

  it('writes edits to the selected file', async () => {
    const { wrapper, store } = setup()
    wrapper.findComponent({ name: 'MonacoCodeEditor' }).vm.$emit('update:modelValue', 'print(1)')
    expect(store.project.files.find((f) => f.path === 'pi-1/main.py')?.content).toBe('print(1)')
  })
})
