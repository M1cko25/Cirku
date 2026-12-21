import { describe, expect, it } from 'vitest'
import { partCatalog, type PartManifest } from '@cirku/parts'
import {
  checkMounts,
  computeMountContacts,
  findMountOffer,
  mountedTransform,
} from '@cirku/parts/mounting'
import { createEmptyProject, parseProject, serializeProject } from '@cirku/project-format'
import { solveCircuit } from '@cirku/sim-core'
import { CommandError, createProjectApi, listCommandSchemas } from './index'

const NOW = '2026-12-21T00:00:00.000Z'
const fresh = () => createEmptyProject({ id: 'p1', name: 'Mounting', now: NOW })

function boardWith(...shields: Array<[string, string, string]>) {
  const api = createProjectApi(fresh())
  api.run('add_part', { id: 'uno', partId: 'uno', name: 'Uno' })
  for (const [id, partId, name] of shields) {
    api.run('add_part', { id, partId, name, mountOn: { hostId: 'uno' } })
  }
  return api
}

function solve(api: ReturnType<typeof createProjectApi>, catalog = partCatalog) {
  return solveCircuit({ parts: api.project.parts, wires: api.project.wires, catalog })
}

const part = (api: ReturnType<typeof createProjectApi>, id: string) =>
  api.project.parts.find((p) => p.id === id)!

describe('mount_part / unmount_part (9.10)', () => {
  it('add_part with mountOn snaps the shield onto the Uno header and records the mount', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', {
      id: 'uno',
      partId: 'uno',
      name: 'Uno',
      transform: { position: [0.1, 0, 0.2], rotation: [0, 0, 0, 1], scale: 1 },
    })
    const result = api.run<{ part: { mount?: unknown; transform: { position: number[] } } }>(
      'add_part',
      { id: 'lcd', partId: 'shield_lcd_keypad', name: 'LCD keypad', mountOn: { hostId: 'uno' } },
    )
    const lcd = part(api, 'lcd')
    expect(lcd.mount).toEqual({ hostId: 'uno', header: 'arduino_r3' })
    expect(lcd.transform.position).toEqual([0.1, 0.0101, 0.2])
    expect(result.output.part.mount).toEqual({ hostId: 'uno', header: 'arduino_r3' })
    expect(api.history).toHaveLength(2)
  })

  it('puts a shield on a Mega 16.51 mm along, and stacks a second shield on a pass-through one', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'mega', partId: 'mega2560', name: 'Mega' })
    api.run('add_part', {
      id: 'm',
      partId: 'shield_motor_l293d',
      name: 'Motor',
      mountOn: { hostId: 'mega' },
    })
    expect(part(api, 'm').transform.position[0]).toBeCloseTo(-0.01651, 6)
    api.run('add_part', {
      id: 'r',
      partId: 'shield_relay_4ch',
      name: 'Relay',
      mountOn: { hostId: 'm' },
    })
    expect(part(api, 'r').transform.position[1]).toBeCloseTo(0.0202, 6)
    expect(part(api, 'r').mount).toEqual({ hostId: 'm', header: 'arduino_r3' })
  })

  it('refuses a second board on the same header, a part that is not a shield, and a loop', () => {
    const api = boardWith(['a', 'shield_proto', 'Proto'])
    expect(() =>
      api.run('add_part', {
        id: 'b',
        partId: 'shield_relay_4ch',
        name: 'Relay',
        mountOn: { hostId: 'uno' },
      }),
    ).toThrow(CommandError)
    expect(() =>
      api.run('add_part', {
        id: 'led',
        partId: 'led_5mm',
        name: 'LED',
        mountOn: { hostId: 'uno' },
      }),
    ).toThrow(/not an expansion board/)
    expect(() => api.run('mount_part', { id: 'a', hostId: 'a' })).toThrow(CommandError)
    api.run('add_part', {
      id: 'c',
      partId: 'shield_relay_4ch',
      name: 'Relay',
      mountOn: { hostId: 'a' },
    })
    expect(() => api.run('mount_part', { id: 'a', hostId: 'c' })).toThrow(/loop|host/)
  })

  it('a mounted board moves and turns with its host, and cannot be moved alone', () => {
    const api = boardWith(['lcd', 'shield_lcd_keypad', 'LCD keypad'])
    api.run('add_part', {
      id: 'relay',
      partId: 'shield_relay_4ch',
      name: 'Relay',
      mountOn: { hostId: 'lcd' },
    })
    const half = Math.SQRT1_2
    api.run('move_part', {
      id: 'uno',
      transform: { position: [0.3, 0, 0.1], rotation: [0, half, 0, half], scale: 1 },
    })
    for (const id of ['lcd', 'relay']) {
      const p = part(api, id)
      expect(p.transform.rotation[1]).toBeCloseTo(half, 6)
      expect(p.transform.position[0]).toBeCloseTo(0.3, 6)
      expect(p.transform.position[2]).toBeCloseTo(0.1, 6)
    }
    expect(part(api, 'relay').transform.position[1]).toBeCloseTo(0.0202, 6)
    expect(() =>
      api.run('move_part', {
        id: 'lcd',
        transform: { position: [1, 0, 1], rotation: [0, 0, 0, 1], scale: 1 },
      }),
    ).toThrow(/mounted on/)
  })

  it('unmounts (the stack above goes with it) and undo / redo restore mount and position', () => {
    const api = boardWith(['lcd', 'shield_lcd_keypad', 'LCD keypad'])
    api.run('add_part', {
      id: 'relay',
      partId: 'shield_relay_4ch',
      name: 'Relay',
      mountOn: { hostId: 'lcd' },
    })
    const before = structuredClone(api.project.parts)
    api.run('unmount_part', { id: 'lcd' })
    expect(part(api, 'lcd').mount).toBeUndefined()
    expect(part(api, 'lcd').transform.position[0]).toBeCloseTo(0.08, 6)
    expect(part(api, 'relay').mount).toEqual({ hostId: 'lcd', header: 'arduino_r3' })
    expect(part(api, 'relay').transform.position[0]).toBeCloseTo(0.08, 6)
    expect(api.undo()).toBe(true)
    expect(api.project.parts).toEqual(before)
    expect(api.redo()).toBe(true)
    expect(part(api, 'lcd').mount).toBeUndefined()
    // mount again, then undo the mount
    api.run('mount_part', { id: 'lcd', hostId: 'uno' })
    expect(part(api, 'lcd').mount?.hostId).toBe('uno')
    expect(part(api, 'lcd').transform.position[0]).toBeCloseTo(0, 6)
    api.undo()
    expect(part(api, 'lcd').mount).toBeUndefined()
    expect(part(api, 'lcd').transform.position[0]).toBeCloseTo(0.08, 6)
    expect(() => api.run('unmount_part', { id: 'uno' })).toThrow(/not mounted/)
  })

  it('removing the host leaves the shields in place, unmounted, and undo mounts them again', () => {
    const api = boardWith(['lcd', 'shield_lcd_keypad', 'LCD keypad'])
    const before = structuredClone(api.project.parts)
    api.run('remove_part', { id: 'uno' })
    expect(api.project.parts).toHaveLength(1)
    expect(part(api, 'lcd').mount).toBeUndefined()
    api.undo()
    expect(api.project.parts).toEqual(before)
  })

  it('shows up in get_project and in the tool list', () => {
    const api = boardWith(['lcd', 'shield_lcd_keypad', 'LCD keypad'])
    const out = api.run<{ parts: Array<{ id: string; mountedOn?: string }> }>(
      'get_project',
      {},
    ).output
    expect(out.parts.find((p) => p.id === 'lcd')?.mountedOn).toBe('uno')
    const names = listCommandSchemas().map((c) => c.name)
    expect(names).toContain('mount_part')
    expect(names).toContain('unmount_part')
    expect(names).not.toContain('restore_mount')
  })
})

describe('mounted pins join the host nets (no wires)', () => {
  it('maps every shield header pin onto the host pin of the same name', () => {
    const api = boardWith(['lcd', 'shield_lcd_keypad', 'LCD keypad'])
    const result = solve(api)
    for (const pin of ['D4', 'D8', 'D10', 'A0', '5V', 'GND_1']) {
      const hostNet = result.getPinNet('uno', pin)
      expect(hostNet, pin).not.toBeNull()
      expect(result.getPinNet('lcd', pin)?.id, pin).toBe(hostNet!.id)
    }
    expect(result.diagnostics.filter((d) => d.code.startsWith('mount_'))).toEqual([])
  })

  it('a stacked shield reaches the base board through the one under it', () => {
    const api = boardWith(['m', 'shield_motor_l293d', 'Motor shield'])
    api.run('add_part', {
      id: 'r',
      partId: 'shield_relay_4ch',
      name: 'Relay shield',
      mountOn: { hostId: 'm' },
    })
    const result = solve(api)
    expect(result.getPinNet('r', 'D4')?.id).toBe(result.getPinNet('uno', 'D4')?.id)
    // Different pins stay different nets.
    expect(result.getPinNet('r', 'D5')?.id).not.toBe(result.getPinNet('uno', 'D4')?.id)
  })

  it('the sensor shield G and V pins land on host ground and 5 V, and its S pin on the board pin', () => {
    const api = boardWith(['ss', 'shield_sensor_v5', 'Sensor shield'])
    const result = solve(api)
    expect(result.getPinNet('ss', 'D9_V')?.id).toBe(result.getPinNet('uno', '5V')?.id)
    expect(result.getPinNet('ss', 'D9_G')?.id).toBe(result.getPinNet('uno', 'GND_1')?.id)
    expect(result.getPinNet('ss', 'D9')?.id).toBe(result.getPinNet('uno', 'D9')?.id)
    expect(result.getPinNet('ss', 'I2C_SDA')?.id).toBe(result.getPinNet('uno', 'SDA')?.id)
    expect(result.getPinNet('ss', 'D9')?.id).not.toBe(result.getPinNet('ss', 'D10')?.id)
  })

  it('refuses to stack on the sensor shield (no pass-through header) as a Problem, not a net', () => {
    const api = boardWith(['ss', 'shield_sensor_v5', 'Sensor shield'])
    api.run('add_part', {
      id: 'r',
      partId: 'shield_relay_4ch',
      name: 'Relay shield',
      mountOn: { hostId: 'ss' },
    })
    const problems = solve(api).diagnostics.filter((d) => d.code === 'mount_wrong_host')
    expect(problems).toHaveLength(1)
    expect(problems[0]!.message).toContain('Relay shield')
    expect(problems[0]!.message).toContain('does not fit Sensor shield')
    expect(
      computeMountContacts(api.project.parts, partCatalog).some(
        (c) => c.from.partInstanceId === 'r',
      ),
    ).toBe(false)
  })
})

describe('Problems for mounted boards', () => {
  it('two shields using the same host pin are reported by name', () => {
    const api = boardWith(['m', 'shield_motor_l293d', 'Motor shield'])
    api.run('add_part', {
      id: 'r',
      partId: 'shield_relay_4ch',
      name: 'Relay shield',
      mountOn: { hostId: 'm' },
    })
    const problems = solve(api).diagnostics.filter((d) => d.code === 'mount_pin_conflict')
    expect(problems).toHaveLength(1)
    expect(problems[0]!.message).toMatch(/^Motor shield and Relay shield both use /)
    for (const pin of ['D4', 'D5', 'D6', 'D7']) expect(problems[0]!.message).toContain(pin)
    expect(problems[0]!.severity).toBe('warning')
  })

  it('reports a single shared pin the short way', () => {
    const api = boardWith(['lcd', 'shield_lcd_keypad', 'LCD keypad'])
    api.run('add_part', {
      id: 'm',
      partId: 'shield_motor_l293d',
      name: 'Motor shield',
      mountOn: { hostId: 'lcd' },
    })
    const messages = solve(api)
      .diagnostics.filter((d) => d.code === 'mount_pin_conflict')
      .map((d) => d.message)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatch(/^LCD keypad and Motor shield both use D4/)
  })

  it('does not flag shields that use different pins, or power and ground', () => {
    const api = boardWith(['p', 'shield_proto', 'Proto'])
    api.run('add_part', {
      id: 'lcd',
      partId: 'shield_lcd_keypad',
      name: 'LCD keypad',
      mountOn: { hostId: 'p' },
    })
    expect(solve(api).diagnostics.filter((d) => d.code.startsWith('mount_'))).toEqual([])
  })

  it('a shield on a host it does not fit (Uno shield on a Pi)', () => {
    const api = createProjectApi(fresh())
    api.run('add_part', { id: 'pi', partId: 'pi4b', name: 'Pi 4' })
    const out = api.run<{ fits: boolean }>('add_part', {
      id: 'm',
      partId: 'shield_motor_l293d',
      name: 'Motor shield',
      mountOn: { hostId: 'pi' },
    })
    expect(out.output).toBeDefined()
    const problems = solve(api).diagnostics.filter((d) => d.code === 'mount_wrong_host')
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ severity: 'error' })
    expect(problems[0]!.message).toBe(
      'Motor shield is an Uno shield and does not fit Pi 4: Uno shields fit the Uno and Mega',
    )
    // mount_part says so too
    const mounted = api.run<{ fits: boolean }>('mount_part', { id: 'm', hostId: 'pi' })
    expect(mounted.output.fits).toBe(false)
  })

  it('a 3.3 V board on the 5 V header (and the reverse)', () => {
    const base = partCatalog.get('shield_relay_4ch')!
    const lowVolt: PartManifest = {
      ...base,
      id: 'shield_3v3_test',
      name: '3.3 V test board',
      mount: { ...base.mount!, voltage: 3.3 },
    }
    const hat: PartManifest = {
      ...base,
      id: 'shield_hat_test',
      name: 'HAT',
      mount: { ...base.mount!, header: 'pi_40pin' },
    }
    const catalog = new Map(partCatalog)
    catalog.set(lowVolt.id, lowVolt)
    catalog.set(hat.id, hat)
    const instance = (
      id: string,
      partId: string,
      name: string,
      mount?: { hostId: string; header: string },
    ) => ({
      id,
      partId,
      name,
      transform: {
        position: [0, 0, 0] as [number, number, number],
        rotation: [0, 0, 0, 1] as [number, number, number, number],
        scale: 1,
      },
      properties: {},
      pinLabels: {},
      ...(mount ? { mount } : {}),
    })
    const uno = instance('uno', 'uno', 'Uno')
    const low = instance('x', 'shield_3v3_test', '3.3 V board', {
      hostId: 'uno',
      header: 'arduino_r3',
    })
    const problems = checkMounts([uno, low], catalog)
    expect(problems).toHaveLength(1)
    expect(problems[0]).toMatchObject({ code: 'mount_voltage_mismatch', severity: 'warning' })
    expect(problems[0]!.message).toBe(
      '3.3 V board is a 3.3 V board on the 5 V header of Uno: the voltage does not match and can damage it',
    )
    // The reverse: a 5 V board on the pass-through header of a 3.3 V board.
    const lowHost: PartManifest = {
      ...base,
      id: 'shield_low_host',
      name: 'Low host',
      mount: { ...base.mount!, voltage: 3.3, passThrough: true },
    }
    catalog.set(lowHost.id, lowHost)
    catalog.set('shield_five', {
      ...base,
      id: 'shield_five',
      name: 'Five',
      mount: { ...base.mount!, voltage: 5 },
    })
    const host = instance('lh', 'shield_low_host', 'Low host', {
      hostId: 'uno',
      header: 'arduino_r3',
    })
    const five = instance('f', 'shield_five', '5 V board', { hostId: 'lh', header: 'arduino_r3' })
    const reverse = checkMounts([uno, host, five], catalog).filter(
      (p) => p.code === 'mount_voltage_mismatch',
    )
    // 'lh' is a 3.3 V board on the 5 V Uno; 'f' is a 5 V board on the 3.3 V pass-through header of 'lh'.
    expect(reverse.map((p) => p.partIds[0])).toEqual(['lh', 'f'])
    expect(reverse[1]!.message).toBe(
      '5 V board is a 5 V board on the 3.3 V header of Low host: the voltage does not match and can damage it',
    )
    // The Pi's 40-pin header is 3.3 V (9.14): a 5 V HAT on it is a voltage mismatch, on an Uno a wrong host.
    const pi = instance('pi', 'pi4b', 'Pi 4')
    const board = instance('h', 'shield_hat_test', '5 V HAT', { hostId: 'pi', header: 'pi_40pin' })
    expect(findMountOffer('pi4b', 'pi_40pin', catalog)).toBeDefined()
    expect(checkMounts([pi, board], catalog)[0]!.code).toBe('mount_voltage_mismatch')
    const onUno = instance('h2', 'shield_hat_test', '5 V HAT', {
      hostId: 'uno',
      header: 'pi_40pin',
    })
    expect(checkMounts([uno, onUno], catalog)[0]!.code).toBe('mount_wrong_host')
  })
})

describe('mounts in the saved file', () => {
  it('survives save and open, and old files without mounts still open', () => {
    const api = boardWith(['lcd', 'shield_lcd_keypad', 'LCD keypad'])
    const text = serializeProject(api.project)
    const back = parseProject(text)
    expect(back.ok).toBe(true)
    if (back.ok) {
      expect(back.project.parts.find((p) => p.id === 'lcd')?.mount).toEqual({
        hostId: 'uno',
        header: 'arduino_r3',
      })
      const loaded = createProjectApi(fresh())
      loaded.load(back.project)
      expect(solve(loaded).getPinNet('lcd', 'D8')?.id).toBe(
        solve(loaded).getPinNet('uno', 'D8')?.id,
      )
    }
    const old = JSON.parse(text)
    old.schemaVersion = 1
    for (const p of old.parts) delete p.mount
    expect(parseProject(JSON.stringify(old)).ok).toBe(true)
  })

  it('mountedTransform keeps the stack aligned at any orientation', () => {
    const host = { transform: { position: [1, 2, 3], rotation: [0, 0, 0, 1], scale: 1 } } as const
    const t = mountedTransform(host, { origin: [0.01, 0.02, 0.03] })
    expect(t.position).toEqual([1.01, 2.02, 3.03])
  })
})
