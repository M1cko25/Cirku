import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { useMcpStore } from '@/stores/mcp'
import AssistantPanel from './AssistantPanel.vue'

let wrapper: VueWrapper
async function open(withKey = false) {
  const platform = createMockPlatform()
  if (withKey) await platform.aiSaveKey('sk-ant-test')
  wrapper = mount(AssistantPanel, { global: { provide: { [PlatformKey as symbol]: platform } } })
  await flushPromises()
}
const has = (id: string) => wrapper.find(`[data-testid="${id}"]`).exists()
const text = (id: string) => wrapper.get(`[data-testid="${id}"]`).text()

describe('Assistant panel', () => {
  beforeEach(() => setActivePinia(createPinia()))
  afterEach(() => wrapper.unmount())

  it('without a key or an app, offers both ways and hides the chat modes', async () => {
    await open()
    expect(has('assistant-connect-app')).toBe(true)
    expect(has('assistant-add-key')).toBe(true)
    expect(has('mode-explain')).toBe(false)
    expect(has('new-chat')).toBe(false)
  })

  it('names the connected app, switches its access and goes back when it leaves', async () => {
    const mcp = useMcpStore()
    await open()
    mcp.connections = [{ id: 1, client: 'Claude Desktop' }]
    await flushPromises()
    expect(text('connected-app')).toContain('Claude Desktop is connected')
    expect(text('connected-app-access-hint')).toContain('not change it')
    expect(has('mode-explain')).toBe(false)

    await wrapper.get('[data-testid="connected-app-read-write"]').trigger('click')
    expect(mcp.access).toBe('read-write')
    expect(text('connected-app-access-hint')).toContain('undo')

    mcp.connections = []
    await flushPromises()
    expect(has('connected-app')).toBe(false)
    expect(has('assistant-connect-app')).toBe(true)
  })

  it('lists the last five calls in plain words, with refusals', async () => {
    const mcp = useMcpStore()
    mcp.connections = [{ id: 1, client: null }]
    const call = { time: Date.now(), client: 'AI app', status: 'ok' as const }
    mcp.log = [
      { ...call, tool: 'add_part', status: 'refused' },
      ...Array.from({ length: 6 }, () => ({ ...call, tool: 'move_part' })),
    ]
    await open()
    expect(text('connected-app')).toContain('An AI app is connected')
    const rows = wrapper.findAll('[data-testid="connected-app-log"] li')
    expect(rows).toHaveLength(5)
    expect(rows[0]!.text()).toContain('Add a part · refused (read only)')
    expect(rows[1]!.text()).toContain('Move part')
  })

  it('with a key, shows the modes with a hint and the app as one line', async () => {
    useMcpStore().connections = [
      { id: 1, client: 'Claude Desktop' },
      { id: 2, client: 'Cursor' },
    ]
    await open(true)
    expect(text('mode-hint')).toContain('Never changes')
    await wrapper.get('[data-testid="mode-suggest"]').trigger('click')
    expect(text('mode-hint')).toContain('You choose')
    expect(text('connected-app')).toBe('Claude Desktop and Cursor are also connected')
    await wrapper.get('[data-testid="connected-app-toggle"]').trigger('click')
    expect(has('connected-app-read-write')).toBe(true)
  })
})
