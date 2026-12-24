import { beforeEach, describe, expect, it, vi } from 'vitest'
import { config, flushPromises, mount } from '@vue/test-utils'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { createPinia, setActivePinia } from 'pinia'
import { TooltipProvider } from '@/components/ui/tooltip'
import { setHardwareService, type HardwareService } from '@/services/hardware/hardwareService'
import { useHardwareStore } from '@/stores/hardware'
import { useProjectStore } from '@/stores/project'
import UploadToBoardButton from './UploadToBoardButton.vue'

config.global.provide = { [PlatformKey as symbol]: createMockPlatform() }

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))
vi.mock('@cirku/ui', async (orig) => ({
  ...(await orig<typeof import('@cirku/ui')>()),
  isTauri: () => true,
}))

function service(ports: { address: string; label: string; protocol: string }[]) {
  const svc = {
    listPorts: vi.fn(async () => ports),
    upload: vi.fn(async () => ({ ok: true, log: '' })),
    serialOpen: vi.fn(async () => 's1'),
    serialWrite: vi.fn(async () => {}),
    serialReset: vi.fn(async () => {}),
    serialClose: vi.fn(async () => {}),
    onUploadEvent: vi.fn(async () => () => {}),
    onSerialEvent: vi.fn(async () => () => {}),
  } satisfies HardwareService
  setHardwareService(svc)
  return svc
}

function mountButton() {
  return mount(TooltipProvider, {
    slots: { default: UploadToBoardButton },
    attachTo: document.body,
  })
}

describe('UploadToBoardButton', () => {
  beforeEach(() => {
    localStorage.clear()
    document.body.innerHTML = ''
    setActivePinia(createPinia())
  })

  it('is disabled until a board is plugged in', async () => {
    service([])
    useProjectStore().run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
    const wrapper = mountButton()
    await flushPromises()
    expect(wrapper.get('[data-testid="upload-to-board"]').attributes('disabled')).toBeDefined()
  })

  it('uploads the board to the detected port and remembers it', async () => {
    const svc = service([{ address: 'COM5', label: 'Arduino Uno', protocol: 'serial' }])
    useProjectStore().run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
    const hw = useHardwareStore()
    hw.setAskBeforeUploading(false)
    const wrapper = mountButton()
    await flushPromises()
    const btn = wrapper.get('[data-testid="upload-to-board"]')
    expect(btn.attributes('disabled')).toBeUndefined()
    await btn.trigger('click')
    await flushPromises()
    expect(svc.upload).toHaveBeenCalledWith(expect.objectContaining({ port: 'COM5' }))
    expect(hw.lastPortFor('uno-1')).toBe('COM5')
  })
})
