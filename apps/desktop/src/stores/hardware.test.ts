import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import {
  setHardwareService,
  type HardwareService,
  type HwSerialEvent,
  type HwUploadEvent,
  type HwUploadResult,
} from '@/services/hardware/hardwareService'
import { useCompilerStore } from '@/stores/compiler'
import { useProjectStore } from '@/stores/project'
import { useHardwareStore } from './hardware'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))
vi.mock('@cirku/ui', async (orig) => ({
  ...(await orig<typeof import('@cirku/ui')>()),
  isTauri: () => true,
}))

function fakeService() {
  let onUpload: (e: HwUploadEvent) => void = () => {}
  let onSerial: (e: HwSerialEvent) => void = () => {}
  let uploadResult: HwUploadResult = { ok: true, log: 'avrdude done' }
  let sessions = 0
  const svc = {
    listPorts: vi.fn(async () => [
      {
        address: 'COM5',
        label: 'Arduino Uno',
        protocol: 'serial',
        detectedFqbn: 'arduino:avr:uno',
      },
    ]),
    upload: vi.fn(async (req: { uploadId: string }) => {
      onUpload({ uploadId: req.uploadId, phase: 'uploading', percent: 63 })
      return uploadResult
    }),
    serialOpen: vi.fn(async () => `s${++sessions}`),
    serialWrite: vi.fn(async () => {}),
    serialReset: vi.fn(async () => {}),
    serialClose: vi.fn(async () => {}),
    onUploadEvent: vi.fn(async (h: (e: HwUploadEvent) => void) => {
      onUpload = h
      return () => {}
    }),
    onSerialEvent: vi.fn(async (h: (e: HwSerialEvent) => void) => {
      onSerial = h
      return () => {}
    }),
  } satisfies HardwareService
  return {
    svc,
    emitSerial: (e: HwSerialEvent) => onSerial(e),
    setResult: (r: HwUploadResult) => (uploadResult = r),
  }
}

function setup() {
  const f = fakeService()
  setHardwareService(f.svc)
  const project = useProjectStore()
  project.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
  const hw = useHardwareStore()
  hw.setAskBeforeUploading(false)
  return { f, hw, project }
}

describe('hardware store: upload', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('uploads with the sketch, remembers the port and ends Done', async () => {
    const { f, hw } = setup()
    await hw.uploadBoard('uno-1', 'COM5')
    expect(f.svc.upload).toHaveBeenCalledWith(
      expect.objectContaining({ fqbn: 'arduino:avr:uno', port: 'COM5', sketchName: 'sketch.ino' }),
    )
    expect(hw.upload?.phase).toBe('done')
    expect(hw.lastPortFor('uno-1')).toBe('COM5')
    expect(JSON.parse(localStorage.getItem('cirku.hardware.v1')!).lastPortByBoard).toEqual({
      'uno-1': 'COM5',
    })
  })

  it('asks first and does nothing on Cancel; "Don\'t ask again" is per project', async () => {
    const { f, hw, project } = setup()
    hw.setAskBeforeUploading(true)
    const p = hw.uploadBoard('uno-1', 'COM5')
    expect(hw.confirmRequest).toEqual({ boardName: 'Uno 1', port: 'COM5' })
    hw.answerConfirm(false)
    await p
    expect(f.svc.upload).not.toHaveBeenCalled()

    const p2 = hw.uploadBoard('uno-1', 'COM5')
    hw.answerConfirm(true, true)
    await p2
    expect(f.svc.upload).toHaveBeenCalledTimes(1)
    await hw.uploadBoard('uno-1', 'COM5')
    expect(hw.confirmRequest).toBeNull()
    expect(hw.settings.skipConfirmProjects).toEqual([project.project.id])
  })

  it('shows plain errors by errorKind, with the raw log', async () => {
    const { f, hw } = setup()
    f.setResult({ ok: false, errorKind: 'busy', log: 'raw avrdude log' })
    await hw.uploadBoard('uno-1', 'COM5')
    expect(hw.upload?.phase).toBe('error')
    expect(hw.upload?.errorTitle).toContain('COM5 is in use by another app')
    expect(hw.upload?.log).toBe('raw avrdude log')
  })

  it('offers the existing core download for core_missing', async () => {
    const { f, hw, project } = setup()
    project.run('add_part', { id: 'esp-1', partId: 'esp32_devkit_v1', name: 'ESP32 1' })
    f.setResult({ ok: false, errorKind: 'core_missing', message: 'esp32:esp32', log: '' })
    await hw.uploadBoard('esp-1', 'COM7')
    expect(f.svc.upload).toHaveBeenCalledWith(
      expect.objectContaining({ fqbn: 'esp32:esp32:esp32' }),
    )
    expect(hw.upload?.coreId).toBe('esp32:esp32')
    expect(useCompilerStore().pendingCorePrompt?.coreId).toBe('esp32:esp32')
  })

  it('keeps compiler diagnostics for the real build', async () => {
    const { f, hw } = setup()
    f.setResult({
      ok: false,
      errorKind: 'compile',
      log: '',
      diagnostics: [{ file: 'sketch.ino', line: 3, column: 1, severity: 'error', message: 'nope' }],
    })
    await hw.uploadBoard('uno-1', 'COM5')
    expect(hw.upload?.diagnostics).toHaveLength(1)
    expect(hw.upload?.errorTitle).toContain("doesn't build for the real board")
  })

  it('does not list boards that cannot be flashed in v1', () => {
    const { hw, project } = setup()
    project.run('add_part', { id: 'esp8266-1', partId: 'esp8266_nodemcu', name: 'NodeMCU' })
    expect(hw.uploadableBoards.map((b) => b.id)).toEqual(['uno-1'])
  })
})

describe('hardware store: real serial source', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    vi.useRealTimers()
  })

  it('opens only while a viewer shows it, reads data, writes and resets', async () => {
    const { f, hw } = setup()
    await hw.selectSource({ kind: 'real', port: 'COM5' }, 'void setup(){Serial.begin(115200);}')
    expect(hw.realBaud).toBe(115200)
    expect(f.svc.serialOpen).not.toHaveBeenCalled()

    hw.retainSerial()
    await flushPromises()
    expect(f.svc.serialOpen).toHaveBeenCalledWith('COM5', 115200)
    expect(hw.realStatus).toBe('open')

    f.emitSerial({ sessionId: 's1', kind: 'data', data: 'hello\nwor' })
    f.emitSerial({ sessionId: 's1', kind: 'data', data: 'ld\n' })
    expect(hw.realLines.map((l) => l.text)).toEqual(['hello', 'world'])

    expect(await hw.sendReal('x\n')).toBe(true)
    expect(f.svc.serialWrite).toHaveBeenCalledWith('s1', 'x\n')
    await hw.resetBoard()
    expect(f.svc.serialReset).toHaveBeenCalledWith('s1')
  })

  it('feeds only complete lines to the plotter listener', async () => {
    const { f, hw } = setup()
    await hw.selectSource({ kind: 'real', port: 'COM5' })
    hw.retainSerial()
    await flushPromises()
    const seen: string[] = []
    hw.onRealLine((l) => seen.push(l.text))
    f.emitSerial({ sessionId: 's1', kind: 'data', data: '1 2\n3' })
    expect(seen).toEqual(['1 2'])
    f.emitSerial({ sessionId: 's1', kind: 'data', data: ' 4\n' })
    expect(seen).toEqual(['1 2', '3 4'])
  })

  it('says "COM5 disconnected" and reconnects when the port comes back', async () => {
    const { f, hw } = setup()
    await hw.selectSource({ kind: 'real', port: 'COM5' })
    hw.retainSerial()
    await flushPromises()
    f.emitSerial({ sessionId: 's1', kind: 'closed' })
    expect(hw.realStatus).toBe('waiting')
    expect(hw.realLines.at(-1)?.text).toBe('COM5 disconnected')

    await hw.refreshPorts()
    // The port is listed again: polling reopens the session.
    hw.startPortPolling()
    await vi.waitFor(() => expect(f.svc.serialOpen).toHaveBeenCalledTimes(2), { timeout: 4000 })
    expect(hw.realStatus).toBe('open')
    hw.stopPortPolling()
  })

  it('closes the monitor for an upload and reopens it afterwards', async () => {
    const { f, hw } = setup()
    await hw.selectSource({ kind: 'real', port: 'COM5' })
    hw.retainSerial()
    await flushPromises()
    await hw.uploadBoard('uno-1', 'COM5')
    await flushPromises()
    expect(f.svc.serialClose).toHaveBeenCalledWith('s1')
    expect(f.svc.serialOpen).toHaveBeenCalledTimes(2)
    expect(hw.realStatus).toBe('open')
  })

  it('reopens at the new baud', async () => {
    const { f, hw } = setup()
    await hw.selectSource({ kind: 'real', port: 'COM5' })
    hw.retainSerial()
    await flushPromises()
    await hw.setRealBaud(57600)
    expect(f.svc.serialClose).toHaveBeenCalledWith('s1')
    expect(f.svc.serialOpen).toHaveBeenLastCalledWith('COM5', 57600)
  })
})
