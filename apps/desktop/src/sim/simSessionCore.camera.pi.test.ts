// @vitest-environment node
import { createNodeGuestLauncher } from '@cirku/emulators/node-guest-launcher'
import { partCatalog } from '@cirku/parts'
import { findMountOffer, mountedTransform } from '@cirku/parts/mounting'
import { TestPatternSource } from '@cirku/sim-core'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { afterEach, describe, expect, it } from 'vitest'
import { SimSessionCore } from './simSessionCore'
import type { SimSessionConfig } from './simTypes'

/*
 * 9.4 / 9.6 exit gate through the session core (headless): a Pi 4 with a Pi Camera on its CSI ribbon
 * runs a Python OpenCV motion-detection script and flags the person walking through the test-pattern
 * room (WebGL is not available here, the app renders the 3D scene instead, ADR-095/096). The
 * 3D-scene source path (lockstep renderer, here a software source) repeats exactly for a seed, and
 * a webcam or video source marks the run as not repeatable. numpy and opencv-python come from the
 * Pyodide CDN on the first run (cached afterwards).
 */

function part(id: string, partId: string, extra: Partial<PartInstance> = {}): PartInstance {
  return {
    id,
    partId,
    name: id,
    transform: { ...IDENTITY_TRANSFORM },
    properties: {},
    pinLabels: {},
    ...extra,
  } as PartInstance
}

function piWithCamera(cameraPartId = 'picam_v2', props: Record<string, unknown> = {}) {
  const offer = findMountOffer('pi4b', 'pi_csi', partCatalog)!
  return [
    part('pi', 'pi4b'),
    part('cam', cameraPartId, {
      transform: mountedTransform({ transform: IDENTITY_TRANSFORM }, offer),
      mount: { hostId: 'pi', header: 'pi_csi' },
      properties: {
        ...(partCatalog.get(cameraPartId)?.properties as Record<string, unknown>),
        ...props,
      },
    }),
  ]
}

function config(parts: PartInstance[], python: string, seed = 5): SimSessionConfig {
  const manifests = [...new Set(parts.map((p) => p.partId))]
    .map((id) => partCatalog.get(id))
    .filter((m) => m !== undefined)
  return {
    seed,
    parts,
    wires: [],
    contacts: [],
    manifests,
    boards: [{ id: 'pi', partId: 'pi4b', mcu: 'pi', hex: '', python }],
    customBehaviours: [],
    world: {
      environment: { temperatureC: 21, humidityPct: 50, lightLux: 300 },
      scene: { models: [] },
    },
    pressedButtons: [],
    potRatios: {},
    benchSupplies: {},
  } as unknown as SimSessionConfig
}

const cores: SimSessionCore[] = []
afterEach(() => {
  for (const c of cores.splice(0)) c.dispose()
})

async function run(cfg: SimSessionConfig, ms: number, setup?: (core: SimSessionCore) => void) {
  const core = new SimSessionCore(cfg, { guestLauncher: createNodeGuestLauncher() })
  cores.push(core)
  setup?.(core)
  await core.bootGuests()
  let out = ''
  for (let i = 0; i < ms / 50; i++) {
    core.stepSlices(50)
    for (const u of core.takeSnapshot().uart) {
      if (u.boardId === 'pi') out += String.fromCharCode(...u.bytes)
    }
  }
  return { core, out }
}

const MOTION = `
import time
import cv2
from picamera2 import Picamera2

cam = Picamera2()
cam.configure(cam.create_preview_configuration(main={"format": "RGB888", "size": (320, 240)}))
cam.start()
frame = cam.capture_array()
print("shape", frame.shape)
prev = None
hits = 0
for i in range(14):
    frame = cam.capture_array()
    gray = cv2.GaussianBlur(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)[:225], (5, 5), 0)
    if prev is not None:
        _, mask = cv2.threshold(cv2.absdiff(prev, gray), 25, 255, cv2.THRESH_BINARY)
        contours, _ = cv2.findContours(cv2.dilate(mask, None, iterations=2), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        big = [c for c in contours if cv2.contourArea(c) > 150]
        if big:
            hits += 1
            x, y, w, h = cv2.boundingRect(max(big, key=cv2.contourArea))
            print("MOTION person at x=%d" % x)
    prev = gray
    time.sleep(1.0)
print("motion events", hits)
`

const HASHES = `
import hashlib
from picamera2 import Picamera2

cam = Picamera2()
cam.configure(cam.create_preview_configuration(main={"format": "RGB888", "size": (160, 120)}))
cam.start()
for i in range(5):
    print("frame", hashlib.sha256(cam.capture_array().tobytes()).hexdigest()[:16])
`

describe('Pi 4 + Pi Camera: OpenCV motion detection (9.4 exit gate)', () => {
  it('flags the walking person; the array shape is the configured size', async () => {
    const { core, out } = await run(config(piWithCamera(), MOTION), 17_000)
    expect(out).toContain('shape (240, 320, 3)')
    const xs = [...out.matchAll(/MOTION person at x=(\d+)/g)].map((m) => Number(m[1]))
    expect(xs.length).toBeGreaterThanOrEqual(10)
    expect(xs[xs.length - 1]).toBeGreaterThan(xs[0]! + 40) // the person walks left to right
    expect(out).toMatch(/motion events 1\d/)
    expect(core.cameraOf('pi')!.frames[0]).toMatchObject({ width: 320, height: 240 })
    expect(core.cameraHub.sourceInfo()).toMatchObject([
      { cameraId: 'cam', kind: 'scene', deterministic: true },
    ])
  }, 180_000)
})

describe('3D-scene source path is repeatable in lockstep (9.6)', () => {
  const hashesFor = async (sessionSeed: number, rendererSeed: number) => {
    const requests: { timeNs: number; index: number }[] = []
    const { core, out } = await run(config(piWithCamera(), HASHES, sessionSeed), 3000, (c) => {
      const renderer = new TestPatternSource(rendererSeed)
      c.cameraHub.setLockstepRenderer((req) => {
        requests.push({ timeNs: req.timeNs, index: req.index })
        return renderer.capture(req)
      })
    })
    return { hashes: [...out.matchAll(/frame ([0-9a-f]{16})/g)].map((m) => m[1]!), requests, core }
  }

  it('the same seed gives the same frame hashes, rendered at the simulated times asked for', async () => {
    const a = await hashesFor(5, 9)
    const b = await hashesFor(5, 9)
    expect(a.hashes).toHaveLength(5)
    expect(b.hashes).toEqual(a.hashes)
    expect(new Set(a.hashes).size).toBe(5) // every frame differs (the person moves, the counter ticks)
    expect(b.requests).toEqual(a.requests)
    // Frames are taken when the sensor delivers them (11 ms apart at 90 fps), not on the wall clock.
    const dt = a.requests.slice(1).map((r, i) => r.timeNs - a.requests[i]!.timeNs)
    for (const d of dt) expect(d).toBe(Math.round(1e9 / 90))
    expect(a.requests.map((r) => r.index)).toEqual([0, 1, 2, 3, 4])
    expect(a.core.cameraHub.sourceInfo()[0]).toMatchObject({ kind: 'scene', deterministic: true })
    const other = await hashesFor(5, 10)
    expect(other.hashes).not.toEqual(a.hashes)
  }, 240_000)
})

describe('webcam and video sources are not repeatable (9.6)', () => {
  it.each(['webcam', 'file'])(
    'a %s source marks the run as non-deterministic',
    async (source) => {
      const cfg = config(piWithCamera('picam_v2', { picture_source: source }), HASHES)
      const { core, out } = await run(cfg, 3000, (c) => {
        // the app pushes a live frame (here a flat grey picture) on its own clock
        c.cameraHub.live.push('cam', {
          kind: 'rgba',
          width: 4,
          height: 4,
          data: new Uint8Array(4 * 4 * 4).fill(128),
        })
      })
      expect(out).toContain('frame ')
      expect(new Set([...out.matchAll(/frame ([0-9a-f]{16})/g)].map((m) => m[1])).size).toBe(1)
      expect(core.cameraHub.sourceInfo()).toMatchObject([
        { cameraId: 'cam', kind: source, deterministic: false },
      ])
    },
    120_000,
  )
})
