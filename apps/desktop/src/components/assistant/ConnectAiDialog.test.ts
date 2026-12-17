import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { useMcpStore } from '@/stores/mcp'
import ConnectAiDialog from './ConnectAiDialog.vue'

const mounted: VueWrapper[] = []
const q = (id: string) => document.body.querySelector(`[data-testid="${id}"]`) as HTMLElement | null
async function click(id: string) {
  q(id)!.click()
  await nextTick()
}

describe('Connect an AI app dialog', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    setActivePinia(createPinia())
    const mcp = useMcpStore()
    mcp.info = {
      exePath: String.raw`C:\Cirku\cirku.exe`,
      isDev: true,
      claudeDesktopConfig: null,
      running: true,
    }
    mcp.openDialog('claude-code')
    mounted.push(
      mount(ConnectAiDialog, {
        attachTo: document.body,
        global: { provide: { [PlatformKey as symbol]: createMockPlatform() } },
      }),
    )
  })
  afterEach(() => mounted.splice(0).forEach((w) => w.unmount()))

  it('shows the copy-ready command with the real path, and other tabs', async () => {
    expect(q('mcp-snippet')!.textContent).toBe(
      String.raw`claude mcp add cirku -- "C:\Cirku\cirku.exe" mcp`,
    )
    expect(q('mcp-dev-note')).not.toBeNull()
    await click('mcp-tab-claude-desktop')
    expect(JSON.parse(q('mcp-snippet')!.textContent!).mcpServers.cirku.args).toEqual(['mcp'])
    expect(q('mcp-open-config')).not.toBeNull()
    await click('mcp-tab-other')
    expect(q('mcp-snippet')!.textContent).toContain('Arguments: mcp')
    expect(q('mcp-open-config')).toBeNull()
  })

  it('copies the snippet', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await click('mcp-copy')
    expect(writeText).toHaveBeenCalledWith(q('mcp-snippet')!.textContent)
  })

  it('defaults to read only and switches access', async () => {
    const mcp = useMcpStore()
    expect((q('mcp-access-read') as HTMLInputElement).checked).toBe(true)
    await click('mcp-access-write')
    expect(mcp.access).toBe('read-write')
  })

  it('shows the status line with the client and recent calls', async () => {
    const mcp = useMcpStore()
    expect(q('mcp-status')!.textContent).toContain('Not connected')
    mcp.connections = [{ id: 1, client: 'Claude Code' }]
    mcp.log = [{ time: Date.now(), client: 'Claude Code', tool: 'compile', status: 'rate-limited' }]
    await nextTick()
    expect(q('mcp-status')!.textContent).toContain('Connected · Claude Code')
    expect(q('mcp-log')!.textContent).toMatch(/compile · rate limit hit · just now/)
    expect(q('mcp-disconnect')).not.toBeNull()
  })
})
