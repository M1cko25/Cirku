import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const model = { updateOptions: vi.fn(), dispose: vi.fn() }
const editor = {
  getModel: () => model,
  getValue: () => '',
  setValue: vi.fn(),
  onDidChangeModelContent: vi.fn(),
  updateOptions: vi.fn(),
  dispose: vi.fn(),
}
const monaco = {
  editor: {
    create: vi.fn(() => editor),
    defineTheme: vi.fn(),
    setModelLanguage: vi.fn(),
    setModelMarkers: vi.fn(),
  },
  MarkerSeverity: { Warning: 4, Error: 8 },
}

vi.mock('./monacoLoader', () => ({ loadMonaco: vi.fn(async () => monaco) }))

import MonacoCodeEditor from './MonacoCodeEditor.vue'

describe('MonacoCodeEditor', () => {
  beforeEach(() => {
    vi.stubGlobal('Worker', class {})
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('creates the editor in the given language and switches when the prop changes', async () => {
    const wrapper = mount(MonacoCodeEditor, {
      props: { modelValue: 'print(1)', language: 'python' },
    })
    await flushPromises()
    expect(monaco.editor.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ language: 'python', tabSize: 4 }),
    )

    await wrapper.setProps({ language: 'cpp' })
    expect(monaco.editor.setModelLanguage).toHaveBeenCalledWith(model, 'cpp')
    expect(model.updateOptions).toHaveBeenCalledWith({ tabSize: 2 })
    wrapper.unmount()
  })

  it('defaults to C++', async () => {
    mount(MonacoCodeEditor, { props: { modelValue: '' } })
    await flushPromises()
    expect(monaco.editor.create).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ language: 'cpp' }),
    )
  })

  it('falls back to a labelled textarea without Worker support', async () => {
    vi.unstubAllGlobals()
    const wrapper = mount(MonacoCodeEditor, { props: { modelValue: 'x', language: 'python' } })
    await flushPromises()
    expect(wrapper.find('textarea[aria-label="Python code editor"]').exists()).toBe(true)
  })
})
