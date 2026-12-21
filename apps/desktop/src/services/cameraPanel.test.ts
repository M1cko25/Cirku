import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { describe, expect, it } from 'vitest'
import {
  FpsMeter,
  cameraInfoLine,
  listProjectCameras,
  lowGraphicsNote,
  snapshotDefaultPath,
  snapshotFileName,
} from './cameraPanel'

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

describe('listProjectCameras', () => {
  it('lists the ESP32-CAM and a Pi camera with mode, field of view and source', () => {
    const cams = listProjectCameras(
      [
        part('uno', 'uno'),
        part('cam', 'esp32_cam', { properties: { resolution: 'QVGA', picture_source: 'webcam' } }),
        part('pi', 'pi4b'),
        part('pc', 'picam_v3', { mount: { hostId: 'pi', header: 'pi_csi' } }),
      ],
      partCatalog,
    )
    expect(cams.map((c) => c.id)).toEqual(['cam', 'pc'])
    expect(cams[0]).toMatchObject({
      sensorId: 'ov2640',
      source: 'webcam',
      mode: { width: 320, height: 240 },
      fovDeg: 55,
    })
    expect(cams[1]).toMatchObject({
      sensorId: 'imx708',
      source: 'scene',
      hostName: 'pi',
      fovDeg: 66,
      mode: { width: 2304, height: 1296 },
    })
  })
})

describe('Camera panel text', () => {
  it('says "Low graphics: 5 fps" only on Low', () => {
    const mode = { width: 640, height: 480, fps: 25 }
    expect(lowGraphicsNote('low', mode)).toBe('Low graphics: 5 fps')
    expect(lowGraphicsNote('medium', mode)).toBeNull()
    expect(lowGraphicsNote('high', mode)).toBeNull()
    expect(lowGraphicsNote('low', { width: 640, height: 480, fps: 3 })).toBe('Low graphics: 3 fps')
  })

  it('builds the resolution, fps and source line', () => {
    expect(cameraInfoLine({ width: 640, height: 480 }, 24.6, 'scene')).toBe(
      '640 x 480 · 25 fps · 3D scene',
    )
    expect(cameraInfoLine({ width: 320, height: 240 }, 9.8, 'webcam')).toBe(
      '320 x 240 · 10 fps · Webcam (live, not repeatable)',
    )
    expect(cameraInfoLine(null, null, 'file')).toContain('— x —')
  })

  it('measures fps over a sliding window', () => {
    const m = new FpsMeter(1000)
    expect(m.fps(0)).toBeNull()
    for (let t = 0; t <= 500; t += 100) m.tick(t)
    expect(m.fps(500)).toBeCloseTo(10, 5)
    expect(m.fps(5000)).toBeNull()
  })
})

describe('snapshot file', () => {
  it('names the PNG after the project and camera and offers the project folder', () => {
    const name = snapshotFileName('My Robot!', 'ESP32-CAM 1', new Date(2026, 11, 21, 9, 5, 7))
    expect(name).toBe('my-robot-esp32-cam-1-20261221-090507.png')
    expect(snapshotDefaultPath('C:\\Users\\me\\robot.cirku', name)).toBe(`C:\\Users\\me\\${name}`)
    expect(snapshotDefaultPath('/home/me/robot.cirku', name)).toBe(`/home/me/${name}`)
    expect(snapshotDefaultPath(null, name)).toBe(name)
  })
})
