import type { ProjectHost, SimStatusInfo } from '../index'
import type { ProjectApi } from '../api'
import { createMemoryCustomPartsHost } from '../customPartsMemory'

/** A host with a fake simulation: Run makes D13 and the LED toggle, Serial prints "blink". */
export function stubHost(getProject: () => ProjectApi['project']) {
  let sim: SimStatusInfo = { status: 'idle', speed: 1, simTimeSeconds: 0, error: null }
  const compiled: string[] = []
  const customParts = createMemoryCustomPartsHost({ now: () => '2026-12-17T00:00:00.000Z' })
  const host: ProjectHost = {
    ...customParts.host,
    listParts: () => [{ id: 'uno', name: 'Arduino Uno', category: 'boards', fidelity: 'high' }],
    getPartDatasheet: (id) =>
      id === 'uno'
        ? {
            id,
            name: 'Arduino Uno',
            category: 'boards',
            fidelity: 'high',
            properties: {},
            pins: [{ id: 'D13', label: 'D13', type: 'digital' }],
          }
        : null,
    async compile(boardId) {
      compiled.push(boardId)
      return { boardId, ok: true, sizeBytes: 924, diagnostics: [], summary: 'mock compile' }
    },
    lastCompileReport: () => null,
    async start() {
      sim = { ...sim, status: 'running', simTimeSeconds: 2 }
      return sim
    },
    pause: () => (sim = { ...sim, status: 'paused' }),
    async step() {
      return (sim = { ...sim, status: 'paused' })
    },
    stop: () => (sim = { ...sim, status: 'idle', simTimeSeconds: 0 }),
    setSpeed: (speed) => (sim = { ...sim, speed }),
    status: () => sim,
    readSerial: () => [{ id: 1, timeSeconds: 0.5, text: 'blink' }],
    readTerminal: () => [],
    readRealSerial: () => ({ open: false, port: null, baud: null, lines: [] }),
    readPins(partId) {
      const all = {
        'uno-1': { D13: { label: '5 V', tone: 'high' as const } },
        'led-1': { anode: { label: '1.8 V', tone: 'analog' as const } },
      }
      return partId ? { [partId]: ((all as Record<string, unknown>)[partId] ?? {}) as never } : all
    },
    mqttMessages: () => [],
    sensorValues: () => [],
    screenshot: async () => ({ mimeType: 'image/png', base64: '' }),
    async triggerEvent() {},
    checkCircuit() {
      // LED needs a resistor: fake rule on the document
      const hasResistor = getProject().parts.some((p) => p.partId === 'resistor')
      const hasLed = getProject().parts.some((p) => p.partId === 'led_5mm')
      return hasLed && !hasResistor
        ? [{ severity: 'warning', message: 'LED 1 has no resistor in series', partIds: ['led-1'] }]
        : []
    },
  }
  return { host, compiled, customParts }
}
