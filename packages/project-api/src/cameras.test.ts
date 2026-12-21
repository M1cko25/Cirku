import { describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import { checkMounts } from '@cirku/parts/mounting'
import { createEmptyProject, type Wire } from '@cirku/project-format'
import { solveCircuit } from '@cirku/sim-core'
import { createCommandRunner, createProjectApi, type CameraSourceSummary } from './index'
import { stubHost } from './testing/stubHost'

/* 9.1 headless: where the camera parts mount, and where they do not. */

const fresh = () =>
  createEmptyProject({ id: 'p1', name: 'Cameras', now: '2026-12-21T00:00:00.000Z' })
const codes = (api: ReturnType<typeof createProjectApi>) =>
  checkMounts(api.project.parts, partCatalog).map((p) => `${p.partIds[0]}:${p.code}`)

describe('ESP32-CAM on its base (9.1, ADR-093)', () => {
  function camOnBase() {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'base', partId: 'base_esp32cam_mb', name: 'Base' })
    api.run('add_part', {
      id: 'cam',
      partId: 'esp32_cam',
      name: 'ESP32-CAM',
      mountOn: { hostId: 'base' },
    })
    return api
  }

  it('seats on the USB base, moves with it and lifts off beside it', () => {
    const api = camOnBase()
    const cam = api.project.parts.find((p) => p.id === 'cam')!
    expect(cam.mount).toEqual({ hostId: 'base', header: 'esp32cam_mb' })
    expect(cam.transform.position).toEqual([0, 0.0101, 0])
    expect(codes(api)).toEqual([])
    api.run('move_part', {
      id: 'base',
      transform: { position: [0.2, 0, 0.1], rotation: [0, 0, 0, 1], scale: 1 },
    })
    expect(api.project.parts.find((p) => p.id === 'cam')!.transform.position).toEqual([
      0.2, 0.0101, 0.1,
    ])
    api.run('unmount_part', { id: 'cam' })
    expect(api.project.parts.find((p) => p.id === 'cam')!.mount).toBeUndefined()
  })

  it('5 V, ground and the serial lines of the base are the camera pins; the base powers it', () => {
    const api = camOnBase()
    const wires: Wire[] = []
    api.run('add_part', { id: 'r', partId: 'resistor', name: 'R' })
    wires.push(
      {
        id: 'w1',
        from: { partInstanceId: 'r', pinId: '1' },
        to: { partInstanceId: 'cam', pinId: '5V' },
        color: '#ef4444',
        bends: [],
      },
      {
        id: 'w2',
        from: { partInstanceId: 'r', pinId: '2' },
        to: { partInstanceId: 'cam', pinId: 'GND_1' },
        color: '#111111',
        bends: [],
      },
    )
    const solved = solveCircuit({ parts: api.project.parts, wires, catalog: partCatalog })
    expect(solved.getPinNet('cam', '5V')?.id).toBe(solved.getPinNet('base', '5V')?.id)
    expect(solved.getPinNet('cam', 'U0T')?.id).toBe(solved.getPinNet('base', 'U0T')?.id)
    expect(solved.getPinNet('cam', 'IO0')?.id).toBe(solved.getPinNet('base', 'IO0')?.id)
    expect(solved.getPinNet('cam', '5V')?.voltage).toBeCloseTo(5, 1)
  })

  it.each(['uno', 'base_esp32_38', 'base_nodemcu', 'pi4b'])(
    'is a wrong-host Problem on %s',
    (host) => {
      const api = createProjectApi(fresh())
      api.run('add_part', { id: 'host', partId: host, name: 'Host' })
      api.run('add_part', { id: 'cam', partId: 'esp32_cam', name: 'ESP32-CAM' })
      const result = api.run('mount_part', { id: 'cam', hostId: 'host' })
      expect((result.output as { fits: boolean }).fits).toBe(false)
      expect(codes(api)).toEqual(['cam:mount_wrong_host'])
      expect(checkMounts(api.project.parts, partCatalog)[0]!.message).toContain(
        'the ESP32-CAM-MB USB base',
      )
    },
  )

  it('an ESP32 DevKit does not fit the camera base, and a base takes one board', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'base', partId: 'base_esp32cam_mb', name: 'Base' })
    api.run('add_part', { id: 'esp', partId: 'esp32_devkit_v1', name: 'ESP32' })
    api.run('mount_part', { id: 'esp', hostId: 'base' })
    expect(codes(api)).toEqual(['esp:mount_wrong_host'])
    const api2 = createProjectApi(fresh())
    api2.run('add_part', { id: 'base', partId: 'base_esp32cam_mb', name: 'Base' })
    api2.run('add_part', { id: 'a', partId: 'esp32_cam', name: 'A', mountOn: { hostId: 'base' } })
    api2.run('add_part', { id: 'b', partId: 'esp32_cam', name: 'B' })
    expect(() => api2.run('mount_part', { id: 'b', hostId: 'base' })).toThrow(/already holds/)
  })
})

describe('Pi cameras on the Pi camera connector (9.1)', () => {
  function piWithCamera(camera: string) {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'pi', partId: 'pi4b', name: 'Pi' })
    api.run('add_part', {
      id: 'cam',
      partId: camera,
      name: 'Camera',
      transform: { position: [0.3, 0, 0.1], rotation: [0, 0, 0, 1], scale: 1 },
    })
    api.run('mount_part', { id: 'cam', hostId: 'pi' })
    return api
  }

  it.each(['picam_v2', 'picam_v3'])(
    '%s joins the Pi by ribbon: own place, shared power pins',
    (id) => {
      const api = piWithCamera(id)
      const cam = api.project.parts.find((p) => p.id === 'cam')!
      expect(cam.mount).toMatchObject({ hostId: 'pi', header: 'pi_csi', ribbon: true })
      expect(cam.transform.position).toEqual([0.3, 0, 0.1]) // not snapped
      api.run('move_part', {
        id: 'pi',
        transform: { position: [0.1, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
      })
      expect(api.project.parts.find((p) => p.id === 'cam')!.transform.position).toEqual([
        0.3, 0, 0.1,
      ])
      expect(codes(api)).toEqual([])
      const solved = solveCircuit({ parts: api.project.parts, wires: [], catalog: partCatalog })
      expect(solved.getPinNet('cam', '3V3_1')?.id).toBe(solved.getPinNet('pi', '3V3_1')?.id)
      expect(solved.getPinNet('cam', 'GND_1')?.id).toBe(solved.getPinNet('pi', 'GND_1')?.id)
    },
  )

  it('a Pi has a HAT and a camera at the same time (different headers)', () => {
    const api = piWithCamera('picam_v3')
    api.run('add_part', { id: 'hat', partId: 'hat_relay_3ch', name: 'Relay HAT' })
    api.run('mount_part', { id: 'hat', hostId: 'pi' })
    expect(codes(api)).toEqual([])
  })

  it.each(['uno', 'esp32_devkit_v1', 'base_esp32cam_mb'])(
    'a Pi camera on %s is a wrong-host Problem',
    (host) => {
      const api = createProjectApi(fresh())
      api.run('add_part', { id: 'host', partId: host, name: 'Host' })
      api.run('add_part', { id: 'cam', partId: 'picam_v2', name: 'Camera' })
      api.run('mount_part', { id: 'cam', hostId: 'host' })
      expect(codes(api)).toEqual(['cam:mount_wrong_host'])
      expect(checkMounts(api.project.parts, partCatalog)[0]!.message).toContain('the Pi 4 and Pi 5')
    },
  )
})

describe('test report and picture sources (9.6)', () => {
  const runSuite = async (cameras?: () => CameraSourceSummary[]) => {
    const api = createProjectApi(fresh())
    const { host } = stubHost(() => api.project)
    const runner = createCommandRunner({ api, host: { ...host, cameraSources: cameras } })
    await runner.invoke('start', {})
    return (
      await runner.invoke('run_test_suite', {
        name: 'cam',
        assertions: [{ kind: 'sim_time_at_least', seconds: 1 }],
      })
    ).output as { passed: boolean; deterministic: boolean; nondeterministicSources: string[] }
  }

  it('a project with no camera, or only the 3D scene, is deterministic', async () => {
    expect(await runSuite()).toMatchObject({ passed: true, deterministic: true })
    expect(
      await runSuite(() => [
        { partId: 'cam', name: 'ESP32-CAM', source: 'scene', deterministic: true },
      ]),
    ).toMatchObject({ deterministic: true, nondeterministicSources: [] })
  })

  it('a webcam or video source marks the report as not repeatable', async () => {
    const report = await runSuite(() => [
      { partId: 'cam', name: 'ESP32-CAM', source: 'scene', deterministic: true },
      { partId: 'pc', name: 'Pi Camera', source: 'webcam', deterministic: false },
    ])
    expect(report.passed).toBe(true)
    expect(report.deterministic).toBe(false)
    expect(report.nondeterministicSources).toEqual(['Pi Camera (pc): webcam'])
  })
})
