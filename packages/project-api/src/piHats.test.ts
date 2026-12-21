import { describe, expect, it } from 'vitest'
import { partCatalog } from '@cirku/parts'
import {
  BREADBOARD_HOLE_TOP_Y,
  computeBreadboardContacts,
  snapPartToBreadboards,
} from '@cirku/parts/breadboard'
import { checkMounts, findMountOffer } from '@cirku/parts/mounting'
import { createEmptyProject, IDENTITY_TRANSFORM, type PartInstance } from '@cirku/project-format'
import { solveCircuit } from '@cirku/sim-core'
import { createProjectApi } from './index'

/*
 * 9.14 headless: Pi HATs mount on the 40-pin header of the Pi 4 B and Pi 5, a HAT on an Uno is a
 * wrong-host Problem, and the GPIO breakout joins the Pi pins by name through its ribbon while it
 * sits on a breadboard of its own.
 */

const fresh = () => createEmptyProject({ id: 'p1', name: 'HATs', now: '2026-12-21T00:00:00.000Z' })

describe('Pi HATs on the 40-pin header', () => {
  it.each(['pi4b', 'pi5'])(
    '%s offers pi_40pin and a HAT snaps onto it, 11 mm above the board',
    (pi) => {
      const offer = findMountOffer(pi, 'pi_40pin', partCatalog)
      expect(offer).toBeDefined()
      const api = createProjectApi(fresh())
      api.run('add_part', { id: 'pi', partId: pi, name: 'Pi' })
      for (const hat of ['hat_sense', 'hat_relay_3ch', 'hat_motor_pca9685']) {
        api.run('add_part', { id: hat, partId: hat, name: hat })
        expect(() => api.run('mount_part', { id: hat, hostId: 'pi' })).not.toThrow()
        api.run('unmount_part', { id: hat })
      }
      api.run('mount_part', { id: 'hat_sense', hostId: 'pi' })
      const hat = api.project.parts.find((p) => p.id === 'hat_sense')!
      expect(hat.mount).toEqual({ hostId: 'pi', header: 'pi_40pin' })
      // 2.5 mm spacers + 1.6 mm board + 11 mm stack: the HAT PCB underside; 10 mm towards -X
      expect(hat.transform.position).toEqual([-0.01, 0.0151, 0])
      expect(checkMounts(api.project.parts, partCatalog)).toEqual([])
      // the HAT follows its Pi
      api.run('move_part', {
        id: 'pi',
        transform: { position: [0.1, 0, 0.2], rotation: [0, 0, 0, 1], scale: 1 },
      })
      expect(api.project.parts.find((p) => p.id === 'hat_sense')!.transform.position).toEqual([
        0.09, 0.0151, 0.2,
      ])
    },
  )

  it('a HAT on an Uno is a wrong-host Problem and joins no pins', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'uno', partId: 'uno', name: 'Uno' })
    api.run('add_part', { id: 'hat', partId: 'hat_relay_3ch', name: 'Relay HAT' })
    const result = api.run('mount_part', { id: 'hat', hostId: 'uno' })
    expect((result.output as { fits: boolean }).fits).toBe(false)
    const problems = checkMounts(api.project.parts, partCatalog)
    expect(problems.map((p) => p.code)).toEqual(['mount_wrong_host'])
    expect(problems[0]!.message).toContain('Pi HAT')
    expect(problems[0]!.message).toContain('the Pi 4 and Pi 5')
  })

  it('an Uno shield on a Pi is a wrong-host Problem', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'pi', partId: 'pi4b', name: 'Pi' })
    api.run('add_part', { id: 'sh', partId: 'shield_relay_4ch', name: 'Shield' })
    api.run('mount_part', { id: 'sh', hostId: 'pi' })
    expect(checkMounts(api.project.parts, partCatalog).map((p) => p.code)).toEqual([
      'mount_wrong_host',
    ])
  })

  it('a Pi has one 40-pin header: a second HAT is refused until the first is lifted off', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'pi', partId: 'pi4b', name: 'Pi' })
    api.run('add_part', { id: 'sense', partId: 'hat_sense', name: 'Sense' })
    api.run('add_part', { id: 'motor', partId: 'hat_motor_pca9685', name: 'Motor' })
    api.run('mount_part', { id: 'sense', hostId: 'pi' })
    // one HAT per header: the second one is refused until the first is lifted off
    expect(() => api.run('mount_part', { id: 'motor', hostId: 'pi' })).toThrow(/already holds/)
  })

  it('the Pi pins reach the HAT: 5 V and GPIO26 are one net with the relay HAT pins', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'pi', partId: 'pi4b', name: 'Pi' })
    api.run('add_part', { id: 'hat', partId: 'hat_relay_3ch', name: 'Relay HAT' })
    api.run('mount_part', { id: 'hat', hostId: 'pi' })
    const solved = solveCircuit({ parts: api.project.parts, wires: [], catalog: partCatalog })
    expect(solved.getPinNet('hat', 'GPIO26')?.id).toBe(solved.getPinNet('pi', 'GPIO26')?.id)
    expect(solved.getPinNet('hat', '5V_1')?.id).toBe(solved.getPinNet('pi', '5V_1')?.id)
  })
})

describe('40-pin GPIO breakout', () => {
  function seated() {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'pi', partId: 'pi4b', name: 'Pi' })
    api.run('add_part', { id: 'bb', partId: 'breadboard_830', name: 'Breadboard' })
    api.run('add_part', {
      id: 'bk',
      partId: 'hat_gpio_breakout',
      name: 'Breakout',
      transform: { ...IDENTITY_TRANSFORM, position: [0, 0.2, 0.3] },
    })
    // seat the breakout across the centre gap, centred on the breadboard
    const bb = {
      id: 'bb',
      partId: 'breadboard_830',
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    }
    const match = snapPartToBreadboards({
      partId: 'hat_gpio_breakout',
      worldPosition: [0.00127, BREADBOARD_HOLE_TOP_Y, 0],
      yawRad: 0,
      breadboards: [bb],
    })
    if (!match) throw new Error('the breakout did not snap onto the breadboard')
    api.run('move_part', {
      id: 'bk',
      transform: { ...IDENTITY_TRANSFORM, position: [...match.snappedPosition] },
    })
    return api
  }

  it('joins the Pi by name through the ribbon without moving: it keeps its place and follows nothing', () => {
    const api = seated()
    const before = api.project.parts.find((p) => p.id === 'bk')!.transform
    api.run('mount_part', { id: 'bk', hostId: 'pi' })
    const bk = api.project.parts.find((p) => p.id === 'bk')!
    expect(bk.mount).toEqual({ hostId: 'pi', header: 'pi_40pin', ribbon: true })
    expect(bk.transform).toEqual(before)
    // the Pi moves, the breakout stays on its breadboard
    api.run('move_part', {
      id: 'pi',
      transform: { position: [0.3, 0, 0.3], rotation: [0, 0, 0, 1], scale: 1 },
    })
    expect(api.project.parts.find((p) => p.id === 'bk')!.transform).toEqual(before)
    // and the breakout itself may be moved (it is not rigidly mounted)
    expect(() =>
      api.run('move_part', {
        id: 'bk',
        transform: {
          ...before,
          position: [before.position[0], before.position[1], before.position[2]],
        },
      }),
    ).not.toThrow()
    expect(checkMounts(api.project.parts, partCatalog)).toEqual([])
  })

  it('puts GPIO17 on its own breadboard column, in the right strip, and GPIO18 below the gap in the same column', () => {
    const api = seated()
    api.run('mount_part', { id: 'bk', hostId: 'pi' })
    const parts = api.project.parts as PartInstance[]
    const contacts = computeBreadboardContacts(
      parts.map((p) => ({
        id: p.id,
        partId: p.partId,
        position: p.transform.position,
        rotation: p.transform.rotation,
      })),
    )
    const holeOf = (pinId: string): string => {
      const c = contacts.find((x) => x.from.partInstanceId === 'bk' && x.from.pinId === pinId)
      if (!c) throw new Error(`${pinId} is not in a hole`)
      return c.to.pinId
    }
    const h17 = holeOf('GPIO17')
    const h18 = holeOf('GPIO18')
    expect(h17).toMatch(/^e\d+$/) // odd physical pin 11: the row next to the gap on one side
    expect(h18).toMatch(/^f\d+$/) // even physical pin 12: the other side, same column
    expect(h17.slice(1)).toBe(h18.slice(1))
    // pins 1 and 3 are two columns apart, 3V3_1 and 5V_1 share a column
    expect(Number(holeOf('GPIO2').slice(1)) - Number(holeOf('3V3_1').slice(1))).toBe(1)
    expect(holeOf('3V3_1').slice(1)).toBe(holeOf('5V_1').slice(1))

    // Solve: Pi GPIO17 driven high shows up on the breadboard strip of its hole, a wire from the
    // same strip (row a of the column) sees it, and the neighbouring column does not.
    const col17 = h17.slice(1)
    const wires = [
      {
        id: 'w1',
        from: { partInstanceId: 'bb', pinId: `a${col17}` },
        to: { partInstanceId: 'bb', pinId: `a${Number(col17) + 5}` },
        color: '#ef4444',
        bends: [],
      },
    ]
    const solved = solveCircuit({
      parts,
      wires,
      contacts,
      catalog: partCatalog,
      pinDrivers: [{ partInstanceId: 'pi', pinId: 'GPIO17', mode: 'output_high' }],
    })
    const netOf = (part: string, pin: string) => solved.getPinNet(part, pin)
    expect(netOf('pi', 'GPIO17')?.id).toBe(netOf('bk', 'GPIO17')?.id)
    expect(netOf('bb', `a${col17}`)?.id).toBe(netOf('pi', 'GPIO17')?.id)
    expect(netOf('bb', `a${col17}`)?.voltage).toBeCloseTo(3.3, 1)
    // the same column below the gap is GPIO18: a different net
    expect(netOf('bb', h18)?.id).toBe(netOf('pi', 'GPIO18')?.id)
    expect(netOf('bb', h18)?.id).not.toBe(netOf('bb', `a${col17}`)?.id)
    // a wire from row a of the column puts the Pi pin on a breadboard column five holes away
    expect(netOf('bb', `a${Number(col17) + 5}`)?.id).toBe(netOf('pi', 'GPIO17')?.id)
  })

  it('unmounting the breakout leaves it where it is', () => {
    const api = seated()
    api.run('mount_part', { id: 'bk', hostId: 'pi' })
    const before = api.project.parts.find((p) => p.id === 'bk')!.transform
    api.run('unmount_part', { id: 'bk' })
    const bk = api.project.parts.find((p) => p.id === 'bk')!
    expect(bk.mount).toBeUndefined()
    expect(bk.transform).toEqual(before)
  })
})
