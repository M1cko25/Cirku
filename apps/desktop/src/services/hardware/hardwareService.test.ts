import { describe, expect, it, vi } from 'vitest'
import {
  HW_SERIAL_EVENT,
  HW_UPLOAD_EVENT,
  createHardwareService,
  type HardwareBackend,
} from './hardwareService'
import {
  describeUploadError,
  parseSerialBaud,
  portDisplay,
  portMismatch,
  realFqbnForPart,
} from './hardwareFormat'
import {
  HARDWARE_SETTINGS_KEY,
  loadHardwareSettings,
  saveHardwareSettings,
} from './hardwareSettings'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn() }))

function fakeBackend() {
  const invoke = vi.fn<HardwareBackend['invoke']>(async () => undefined)
  const handlers = new Map<string, (p: never) => void>()
  const listen: HardwareBackend['listen'] = async (event, handler) => {
    handlers.set(event, handler as never)
    return () => handlers.delete(event)
  }
  return { backend: { invoke, listen } satisfies HardwareBackend, invoke, handlers }
}

describe('hardware service (commands from the design note, section H)', () => {
  it('calls the named commands with the documented arguments', async () => {
    const { backend, invoke } = fakeBackend()
    const svc = createHardwareService(backend)
    invoke.mockResolvedValueOnce([{ address: 'COM5', label: 'x', protocol: 'serial' }])
    expect(await svc.listPorts()).toHaveLength(1)
    expect(invoke).toHaveBeenLastCalledWith('hw_list_ports')

    const request = {
      uploadId: 'u1',
      fqbn: 'arduino:avr:uno',
      source: 's',
      sketchName: 'sketch.ino',
      port: 'COM5',
    }
    invoke.mockResolvedValueOnce({ ok: true, log: '' })
    await svc.upload(request)
    expect(invoke).toHaveBeenLastCalledWith('hw_upload', { request })

    invoke.mockResolvedValueOnce('sess-1')
    expect(await svc.serialOpen('COM5', 9600)).toBe('sess-1')
    expect(invoke).toHaveBeenLastCalledWith('hw_serial_open', { port: 'COM5', baud: 9600 })
    await svc.serialWrite('sess-1', 'hi\n')
    expect(invoke).toHaveBeenLastCalledWith('hw_serial_write', {
      sessionId: 'sess-1',
      data: 'hi\n',
    })
    await svc.serialReset('sess-1')
    expect(invoke).toHaveBeenLastCalledWith('hw_serial_reset', { sessionId: 'sess-1' })
    await svc.serialClose('sess-1')
    expect(invoke).toHaveBeenLastCalledWith('hw_serial_close', { sessionId: 'sess-1' })
  })

  it('subscribes to the two events', async () => {
    const { backend, handlers } = fakeBackend()
    const svc = createHardwareService(backend)
    const up = vi.fn()
    const ser = vi.fn()
    await svc.onUploadEvent(up)
    await svc.onSerialEvent(ser)
    expect([...handlers.keys()].sort()).toEqual([HW_SERIAL_EVENT, HW_UPLOAD_EVENT].sort())
  })
})

describe('hardware format helpers', () => {
  it('maps the ESP32 HAL FQBN to the real core and Pico W to its own variant', () => {
    expect(realFqbnForPart('esp32_devkit_v1', 'cirku:esp32hal:devkit')).toBe('esp32:esp32:esp32')
    expect(realFqbnForPart('pico_w', 'rp2040:rp2040:rpipico')).toBe('rp2040:rp2040:rpipicow')
    expect(realFqbnForPart('esp01', 'cirku:esp8266hal:nodemcu')).toBeNull()
  })

  it('reads the baud from Serial.begin', () => {
    expect(parseSerialBaud('void setup(){ Serial.begin(115200); }')).toBe(115200)
    expect(parseSerialBaud('Serial . begin( 9600 )')).toBe(9600)
    expect(parseSerialBaud('void setup(){}')).toBeNull()
  })

  it('flags a port whose detected board differs from the chosen one', () => {
    const mega = {
      address: 'COM5',
      label: '',
      protocol: 'serial',
      detectedFqbn: 'arduino:avr:mega',
    }
    expect(portMismatch(mega, 'arduino:avr:uno')).toBe(true)
    expect(portMismatch(mega, 'arduino:avr:mega')).toBe(false)
    expect(portMismatch({ ...mega, detectedFqbn: undefined }, 'arduino:avr:uno')).toBe(false)
    expect(
      portMismatch({ ...mega, detectedFqbn: 'esp32:esp32:esp32da' }, 'esp32:esp32:esp32'),
    ).toBe(false)
  })

  it('shows ports with the detected board', () => {
    expect(
      portDisplay({ address: 'COM5', label: 'x', protocol: 'serial', detectedName: 'Arduino Uno' }),
    ).toBe('COM5 · Arduino Uno (detected)')
  })

  it('words the errors in plain language', () => {
    expect(describeUploadError({ ok: false, errorKind: 'busy', log: '' }, 'COM5').title).toContain(
      'COM5 is in use by another app',
    )
    const perm = describeUploadError(
      { ok: false, errorKind: 'permission', log: '' },
      '/dev/ttyUSB0',
    )
    expect(perm.title).toContain('dialout')
    expect(perm.copy).toBe('sudo usermod -a -G dialout $USER')
    expect(
      describeUploadError({ ok: false, errorKind: 'no_answer', log: '' }, 'COM5').title,
    ).toContain('hold BOOT')
  })
})

describe('hardware local settings', () => {
  it('defaults to asking before upload', () => {
    expect(loadHardwareSettings(undefined).askBeforeUploading).toBe(true)
  })

  it('round-trips and ignores junk', () => {
    const store = new Map<string, string>()
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    }
    saveHardwareSettings(storage, {
      askBeforeUploading: false,
      lastPortByBoard: { 'uno-1': 'COM5' },
      skipConfirmProjects: ['p1'],
    })
    expect(loadHardwareSettings(storage)).toEqual({
      askBeforeUploading: false,
      lastPortByBoard: { 'uno-1': 'COM5' },
      skipConfirmProjects: ['p1'],
    })
    store.set(HARDWARE_SETTINGS_KEY, '{nope')
    expect(loadHardwareSettings(storage).askBeforeUploading).toBe(true)
  })
})
