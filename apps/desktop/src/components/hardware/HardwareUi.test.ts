import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import SerialMonitorPanel from '@/components/code/SerialMonitorPanel.vue'
import {
  setHardwareService,
  type HardwareService,
  type HwSerialEvent,
} from '@/services/hardware/hardwareService'
import { useCompilerStore } from '@/stores/compiler'
import { useHardwareStore } from '@/stores/hardware'
import { useProjectStore } from '@/stores/project'
import HardwareSettingsSection from './HardwareSettingsSection.vue'
import HwUploadStrip from './HwUploadStrip.vue'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))
vi.mock('@cirku/ui', async (orig) => ({
  ...(await orig<typeof import('@cirku/ui')>()),
  isTauri: () => true,
}))

function service() {
  let onSerial: (e: HwSerialEvent) => void = () => {}
  const svc = {
    listPorts: vi.fn(async () => [
      { address: 'COM5', label: 'USB serial', protocol: 'serial', vid: '2341', pid: '0043' },
    ]),
    upload: vi.fn(async () => ({
      ok: false,
      errorKind: 'permission' as const,
      log: 'raw log text',
    })),
    serialOpen: vi.fn(async () => 's1'),
    serialWrite: vi.fn(async () => {}),
    serialReset: vi.fn(async () => {}),
    serialClose: vi.fn(async () => {}),
    onUploadEvent: vi.fn(async () => () => {}),
    onSerialEvent: vi.fn(async (h: (e: HwSerialEvent) => void) => {
      onSerial = h
      return () => {}
    }),
  } satisfies HardwareService
  setHardwareService(svc)
  return { svc, emit: (e: HwSerialEvent) => onSerial(e) }
}

const global = { provide: { [PlatformKey as symbol]: createMockPlatform() } }

describe('Settings → Hardware', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('lists ports with IDs, refreshes, and toggles Ask before uploading', async () => {
    const { svc } = service()
    const wrapper = mount(HardwareSettingsSection, { global })
    await flushPromises()
    expect(wrapper.findAll('[data-testid="hardware-port-row"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('2341:0043')
    const before = svc.listPorts.mock.calls.length
    await wrapper.get('[data-testid="hardware-refresh"]').trigger('click')
    expect(svc.listPorts.mock.calls.length).toBe(before + 1)

    const hw = useHardwareStore()
    expect(hw.settings.askBeforeUploading).toBe(true)
    await wrapper.get('[data-testid="hardware-ask-before-upload"]').trigger('click')
    expect(hw.settings.askBeforeUploading).toBe(false)
    wrapper.unmount()
  })
})

describe('Upload progress strip', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('shows the plain error, Copy command and the raw log behind Show details', async () => {
    service()
    useProjectStore().run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
    const hw = useHardwareStore()
    hw.setAskBeforeUploading(false)
    const wrapper = mount(HwUploadStrip, { global })
    await hw.uploadBoard('uno-1', '/dev/ttyUSB0')
    await flushPromises()
    expect(wrapper.text()).toContain("Cirku can't open /dev/ttyUSB0")
    expect(wrapper.text()).toContain('Copy command')
    expect(wrapper.text()).not.toContain('raw log text')
    const details = wrapper.findAll('button').find((b) => b.text() === 'Show details')!
    await details.trigger('click')
    expect(wrapper.text()).toContain('raw log text')
  })
})

describe('Serial Monitor with a real source', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('shows the Real board badge, real output, the disconnect message and Reset board', async () => {
    const { svc, emit } = service()
    useProjectStore().run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
    void useCompilerStore()
    const hw = useHardwareStore()
    const wrapper = mount(SerialMonitorPanel, { global })
    await flushPromises()
    expect(wrapper.find('[data-testid="real-board-badge"]').exists()).toBe(false)

    await hw.selectSource({ kind: 'real', port: 'COM5' }, 'Serial.begin(115200);')
    await flushPromises()
    expect(wrapper.find('[data-testid="real-board-badge"]').exists()).toBe(true)
    expect(svc.serialOpen).toHaveBeenCalledWith('COM5', 115200)
    const baud = wrapper.get('select[aria-label="Serial baud rate"]')
    expect((baud.element as HTMLSelectElement).value).toBe('115200')

    emit({ sessionId: 's1', kind: 'data', data: 'temp 21.5\n' })
    await flushPromises()
    expect(wrapper.text()).toContain('temp 21.5')

    await wrapper.get('button[aria-label="Reset board"]').trigger('click')
    expect(svc.serialReset).toHaveBeenCalledWith('s1')

    emit({ sessionId: 's1', kind: 'closed' })
    await flushPromises()
    expect(wrapper.text()).toContain('COM5 disconnected')
    wrapper.unmount()
  })
})
