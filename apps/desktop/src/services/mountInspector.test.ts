import { describe, expect, it } from 'vitest'
import type { PartInstance } from '@cirku/project-format'
import { buildMountInspectorModel, formatPinsUsed, stackRoot } from './mountInspector'

function part(id: string, partId: string, name: string, hostId?: string): PartInstance {
  return {
    id,
    partId,
    name,
    transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    properties: {},
    ...(hostId ? { mount: { hostId, header: 'arduino_r3' } } : {}),
  } as PartInstance
}

const stack = [
  part('u', 'uno', 'Uno 1'),
  part('m', 'shield_motor_l293d', 'Motor shield', 'u'),
  part('r', 'shield_relay_4ch', 'Relay shield', 'm'),
]

describe('buildMountInspectorModel', () => {
  it('gives an unmounted part with nothing on it an empty model', () => {
    const model = buildMountInspectorModel(stack[0]!, [stack[0]!])
    expect(model.mountedOn).toBeNull()
    expect(model.stack).toEqual([])
    expect(model.pinsUsed).toEqual([])
  })

  it('lists the stack from the base board up, with the current layer marked', () => {
    const model = buildMountInspectorModel(stack[1]!, stack)
    expect(model.stack.map((l) => l.id)).toEqual(['u', 'm', 'r'])
    expect(model.stack.filter((l) => l.current).map((l) => l.id)).toEqual(['m'])
    expect(model.mountedOn).toMatchObject({ id: 'u', name: 'Uno 1' })
    expect(stackRoot(stack, stack[2]!).id).toBe('u')
  })

  it('shows the host (with its stack) for a board that carries a stack', () => {
    const model = buildMountInspectorModel(stack[0]!, stack)
    expect(model.mountedOn).toBeNull()
    expect(model.stack).toHaveLength(3)
  })

  it('marks pins another mounted board also uses and names the other board', () => {
    const model = buildMountInspectorModel(stack[1]!, stack)
    const d4 = model.pinsUsed.find((p) => p.pinId === 'D4')
    expect(d4?.conflict?.withNames).toEqual(['Relay shield'])
    expect(d4?.conflict?.message).toMatch(/both use/)
    const d11 = model.pinsUsed.find((p) => p.pinId === 'D11')
    expect(d11?.conflict).toBeNull()
  })

  it('has no conflicts for one shield alone', () => {
    const model = buildMountInspectorModel(stack[1]!, stack.slice(0, 2))
    expect(model.pinsUsed.length).toBeGreaterThan(0)
    expect(model.pinsUsed.every((p) => p.conflict === null)).toBe(true)
    expect(formatPinsUsed(model.pinsUsed)).toMatch(/^D\d+ /)
  })

  it('reports a board on a host it does not fit', () => {
    const parts = [part('p', 'pi4b', 'Pi 1'), part('m', 'shield_motor_l293d', 'Motor shield', 'p')]
    const model = buildMountInspectorModel(parts[1]!, parts)
    expect(model.otherProblems[0]).toMatch(/does not fit/)
  })
})
