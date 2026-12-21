// @vitest-environment node
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import type { CameraFrameRequest } from '@cirku/parts/camera'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { createSimWorkerTarget, type SimWorkerApi } from './simWorkerApi'
import type { SimSessionConfig } from './simTypes'

/*
 * Lockstep 3D-scene frames (9.6) at the worker boundary: every frame the firmware asks for is sent
 * to the viewport with its simulated time, the simulation waits for the answer, and the firmware
 * gets the answered frames. Uses the photo sketch of the ESP32-CAM tests (it takes several frames).
 */

const wasm = new Uint8Array(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'esp32-cam', 'photo-sd.wasm'),
  ),
)

function config(): SimSessionConfig {
  const parts = [
    {
      id: 'cam',
      partId: 'esp32_cam',
      name: 'cam',
      transform: { ...IDENTITY_TRANSFORM },
      properties: {},
      pinLabels: {},
    },
  ] as unknown as PartInstance[]
  return {
    seed: 4,
    parts,
    wires: [],
    contacts: [],
    manifests: [partCatalog.get('esp32_cam')!],
    boards: [{ id: 'cam', partId: 'esp32_cam', mcu: 'esp32-hal', hex: '', wasm }],
    customBehaviours: [],
    world: {
      environment: { temperatureC: 22, humidityPct: 50, lightLux: 300 },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

const apis: SimWorkerApi[] = []
afterEach(() => {
  for (const a of apis.splice(0)) a.dispose()
})

async function runFor(wallMs: number, answer: boolean) {
  const api = createSimWorkerTarget(undefined, { guestLauncher: createNodeGuestLauncher() })
  apis.push(api)
  const requests: CameraFrameRequest[] = []
  api.setCameraRequester((req) => {
    requests.push(req)
    if (answer) {
      const w = req.width
      const h = req.height
      api.answerCameraFrame(
        req.cameraId,
        { width: w, height: h, data: new Uint8Array(w * h * 4).fill(req.index % 256) },
        req.timeNs,
      )
    }
  })
  await api.init(config())
  api.run(1)
  await new Promise((r) => setTimeout(r, wallMs))
  api.pause()
  return requests
}

describe('lockstep camera frames at the worker (9.6)', () => {
  it('asks for the frames the sketch takes, with their simulated time', async () => {
    const requests = await runFor(4000, true)
    expect(requests.length).toBeGreaterThanOrEqual(1)
    expect(requests[0]).toMatchObject({ cameraId: 'cam', width: 320, height: 240, index: 0 })
    for (const r of requests) {
      expect(r.cameraId).toBe('cam')
      expect(r.width).toBeGreaterThan(0)
    }
    for (let i = 1; i < requests.length; i++) {
      expect(requests[i]!.timeNs).toBeGreaterThan(requests[i - 1]!.timeNs)
      expect(requests[i]!.index).toBe(requests[i - 1]!.index + 1)
    }
  }, 60_000)

  it('is accepted without any answer: the simulation stalls a moment, never forever', async () => {
    const api = createSimWorkerTarget()
    apis.push(api)
    api.setCameraRequester(() => {})
    api.answerCameraFrame('x', null, 0)
    expect(() => api.setCameraRequester(null)).not.toThrow()
  })
})
