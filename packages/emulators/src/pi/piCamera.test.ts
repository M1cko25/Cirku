import { IMX219 } from '@cirku/parts/camera'
import { SimScheduler, TestPatternSource } from '@cirku/sim-core'
import { afterEach, describe, expect, it } from 'vitest'
import { createAvrSimDevice } from '../avr/avrSimDevice'
import { GuestEmulator } from '../guest/GuestEmulator'
import { createNodeGuestLauncher } from '../guest/nodeLauncher'
import { PiCamera } from '../guest/piCamera'
import { PI_TIER1_PROFILE } from './piProfile'

/*
 * Pi camera (9.4): `picamera2` stand-in in Pyodide Tier 1 with OpenCV. numpy and opencv-python are
 * not bundled with the app: Pyodide downloads the wheels from its CDN on first use (cached in
 * node_modules afterwards), so the first run of this file needs network access.
 */

const launcher = createNodeGuestLauncher()
const running: GuestEmulator[] = []

function makePi(program: string, seed = 7) {
  const source = new TestPatternSource(seed)
  const pi = new GuestEmulator({
    deviceId: 'pi-1',
    kind: 'pi',
    profile: PI_TIER1_PROFILE,
    program,
    launcher,
    seed,
    camera: { source, cameraId: 'cam-1', modes: IMX219.modes, sensorId: 'imx219' },
  })
  running.push(pi)
  const scheduler = new SimScheduler({ seed })
  scheduler.registerDevice(createAvrSimDevice(pi))
  const run = (ms: number) => {
    for (let i = 0; i < ms; i++) scheduler.stepSliceSync()
  }
  return { pi, run, text: () => pi.stdout.join('\n') }
}

afterEach(() => {
  for (const pi of running.splice(0)) pi.dispose()
})

const MOTION_SCRIPT = `
import time
import cv2
import numpy as np
from picamera2 import Picamera2

cam = Picamera2()
cam.configure(cam.create_preview_configuration(main={"format": "RGB888", "size": (320, 240)}))
cam.start()
prev = None
for i in range(14):
    frame = cam.capture_array()
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)[:225]  # the bottom rows hold the frame counter
    gray = cv2.GaussianBlur(gray, (5, 5), 0)
    if prev is not None:
        diff = cv2.absdiff(prev, gray)
        _, mask = cv2.threshold(diff, 25, 255, cv2.THRESH_BINARY)
        mask = cv2.dilate(mask, None, iterations=2)
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        big = [c for c in contours if cv2.contourArea(c) > 150]
        if big:
            x, y, w, h = cv2.boundingRect(max(big, key=cv2.contourArea))
            print("MOTION x=%d y=%d w=%d h=%d" % (x, y, w, h))
        else:
            print("still")
    prev = gray
    time.sleep(1.0)
cam.stop()
print("done", cv2.__version__)
`

describe('Raspberry Pi camera (9.4): picamera2 + OpenCV in Pyodide', () => {
  it('a motion-detection script (frame differencing + contours) sees the walking person', () => {
    const { pi, run, text } = makePi(MOTION_SCRIPT)
    run(18_000)
    const out = text()
    expect(out).toContain('done 4.')
    const xs = [...out.matchAll(/MOTION x=(\d+) y=(\d+) w=(\d+) h=(\d+)/g)].map((m) => ({
      x: Number(m[1]),
      y: Number(m[2]),
      w: Number(m[3]),
      h: Number(m[4]),
    }))
    // The person walks left to right (0.8 of the width in 20 s), so a movement is flagged on
    // (almost) every comparison, tall as the person, and its box moves right.
    expect(xs.length).toBeGreaterThanOrEqual(10)
    expect(xs[xs.length - 1]!.x).toBeGreaterThan(xs[0]!.x + 40)
    for (const m of xs) expect(m.h).toBeGreaterThan(40)
    expect(pi.camera!.frames.length).toBe(14)
    expect(pi.camera!.frames[0]).toMatchObject({ width: 320, height: 240 })
  }, 180_000)

  it('capture_array shape follows the configured size and format; capture_file writes the Pi file', () => {
    const { pi, run, text } = makePi(`
import numpy as np
from picamera2 import Picamera2

cam = Picamera2()
print("model", cam.camera_properties["Model"])
cam.configure(cam.create_preview_configuration())
cam.start()
a = cam.capture_array()
print("preview", a.shape, a.dtype, int(a[..., 3].min()))
cam.stop()
cam.configure(cam.create_preview_configuration(main={"format": "RGB888", "size": (200, 100)}))
cam.start()
b = cam.capture_array()
print("rgb888", b.shape)
cam.stop()
cam.configure(cam.create_still_configuration(main={"size": (96, 64)}))
cam.start()
cam.capture_file("/home/pi/shot.jpg")
cam.capture_file("/home/pi/shot.png")
cam.stop()
import os
print("files", os.path.getsize("/home/pi/shot.jpg") > 200, open("/home/pi/shot.png", "rb").read(8))
try:
    cam.configure(cam.create_preview_configuration(main={"size": (4000, 3000)}))
except ValueError as e:
    print("too big", e)
try:
    cam.capture_array()
except RuntimeError as e:
    print("not started")
`)
    run(8000)
    const out = text()
    expect(out).toContain('model imx219')
    expect(out).toContain('preview (480, 640, 4) uint8 255')
    expect(out).toContain('rgb888 (100, 200, 3)')
    expect(out).toContain("files True b'\\x89PNG\\r\\n\\x1a\\n'")
    expect(out).toContain('too big')
    expect(out).toContain('not started')
    expect(pi.camera!.frames.map((f) => `${f.width}x${f.height}`)).toEqual([
      '640x480',
      '200x100',
      '96x64',
      '96x64',
    ])
  }, 180_000)

  it('a Pi without a camera cannot open Picamera2', () => {
    const pi = new GuestEmulator({
      deviceId: 'pi-2',
      kind: 'pi',
      profile: PI_TIER1_PROFILE,
      program:
        'from picamera2 import Picamera2\ntry:\n    Picamera2()\nexcept RuntimeError as e:\n    print("no camera:", e)\n',
      launcher,
      seed: 1,
    })
    running.push(pi)
    const scheduler = new SimScheduler({ seed: 1 })
    scheduler.registerDevice(createAvrSimDevice(pi))
    for (let i = 0; i < 3000; i++) scheduler.stepSliceSync()
    expect(pi.stdout.join('\n')).toContain('no camera:')
    expect(pi.camera).toBeNull()
    expect(PiCamera).toBeDefined()
  }, 120_000)
})
