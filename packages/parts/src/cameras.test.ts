import { describe, expect, it } from 'vitest'
import {
  CAMERA_SENSORS,
  IMX219,
  IMX708,
  OV2640,
  cameraRenderPlan,
  getCameraSensor,
  resolveCameraMode,
} from './camera'
import { findMountOffer, getMountOffers } from './mounting'
import { getPropertyMeta } from './propertyMeta'
import { partCatalog } from './index'

/* 9.1: the camera parts, their sensors and where they mount. */

describe('camera sensors', () => {
  it('OV2640 modes are the esp32-camera framesizes in enum order up to UXGA', () => {
    expect(OV2640.modes[5]).toMatchObject({ id: 'QVGA', width: 320, height: 240 })
    expect(OV2640.modes[8]).toMatchObject({ id: 'VGA', width: 640, height: 480 })
    expect(OV2640.modes[13]).toMatchObject({ id: 'UXGA', width: 1600, height: 1200 })
    expect(OV2640.modes).toHaveLength(14)
  })

  it('Pi cameras have their picamera2 modes and fields of view', () => {
    expect(IMX219.modes.map((m) => m.id)).toContain('3280x2464')
    expect(IMX219.defaultFovDeg).toBe(62.2)
    expect(IMX708.modes.map((m) => m.id)).toContain('4608x2592')
    expect(getCameraSensor('imx708')).toBe(CAMERA_SENSORS.imx708)
    expect(resolveCameraMode(IMX708, 'nonsense').id).toBe(IMX708.defaultMode)
    expect(resolveCameraMode(OV2640, 'qvga').width).toBe(320)
  })

  it('render plan: Low is smaller and slower, High is full size', () => {
    expect(cameraRenderPlan('low', { width: 1600, height: 1200, fps: 8 })).toEqual({
      width: 320,
      height: 240,
      fps: 5,
    })
    expect(cameraRenderPlan('medium', { width: 1600, height: 1200, fps: 8 })).toEqual({
      width: 800,
      height: 600,
      fps: 8,
    })
    expect(cameraRenderPlan('high', { width: 640, height: 480, fps: 25 })).toEqual({
      width: 640,
      height: 480,
      fps: 25,
    })
  })
})

describe('camera parts', () => {
  const CAMERAS = ['esp32_cam', 'picam_v2', 'picam_v3']

  it.each(CAMERAS)('%s has a known sensor, a unit lens direction and a field of view', (id) => {
    const manifest = partCatalog.get(id)!
    expect(manifest, id).toBeDefined()
    const sensor = CAMERA_SENSORS[manifest.camera!.sensor]!
    expect(sensor).toBeDefined()
    const d = manifest.camera!.lens.direction
    expect(Math.hypot(...d)).toBeCloseTo(1, 6)
    const fov = manifest.properties?.fov_deg as number
    expect(fov).toBe(sensor.defaultFovDeg)
    expect(getPropertyMeta('fov_deg', fov).kind).toBe('number')
    expect(manifest.info?.function).toBeTruthy()
  })

  it('the ESP32-CAM declares the esp32cam_mb mount the base expects (ADR-093)', () => {
    const cam = partCatalog.get('esp32_cam')!
    const base = partCatalog.get('base_esp32cam_mb')!
    expect(cam.mount).toMatchObject({ header: 'esp32cam_mb', voltage: 3.3, hostPowered: true })
    for (const pin of cam.mount!.headerPins) {
      expect(base.pins.some((p) => p.id === pin), `base pin ${pin}`).toBe(true)
      expect(cam.pins.some((p) => p.id === pin), `cam pin ${pin}`).toBe(true)
    }
    expect(findMountOffer('base_esp32cam_mb', 'esp32cam_mb', partCatalog)).toBeDefined()
    // the AI-Thinker pinout: 16 pins, three grounds, the UART and the SD card pins
    expect(cam.pins).toHaveLength(16)
    for (const id of ['IO0', 'IO2', 'IO4', 'IO12', 'IO13', 'IO14', 'IO15', 'IO16', 'U0R', 'U0T']) {
      expect(cam.pins.some((p) => p.id === id), id).toBe(true)
    }
    expect(cam.pins.filter((p) => p.type === 'gnd')).toHaveLength(3)
  })

  it.each(['picam_v2', 'picam_v3'])('%s is a ribbon on the Pi camera connector of both Pis', (id) => {
    const cam = partCatalog.get(id)!
    expect(cam.mount).toMatchObject({ header: 'pi_csi', ribbon: true })
    for (const pi of ['pi4b', 'pi5']) {
      expect(getMountOffers(pi, partCatalog).map((o) => o.header)).toContain('pi_csi')
      for (const pin of cam.mount!.headerPins) {
        expect(partCatalog.get(pi)!.pins.some((p) => p.id === pin), `${pi} ${pin}`).toBe(true)
      }
    }
  })

  it('no other host offers the camera headers', () => {
    for (const host of ['uno', 'mega2560', 'esp32_devkit_v1', 'base_esp32_38']) {
      const headers = getMountOffers(host, partCatalog).map((o) => o.header)
      expect(headers).not.toContain('pi_csi')
      expect(headers).not.toContain('esp32cam_mb')
    }
  })
})
