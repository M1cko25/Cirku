import { describe, expect, it } from 'vitest'
import { checkMounts, findMountOffer, mountedTransform, type MountablePart } from './mounting'
import { partCatalog } from './index'

function part(id: string, partId: string, mountOn?: string): MountablePart {
  const base = {
    id,
    partId,
    name: id,
    transform: { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0, 1] as [number, number, number, number], scale: 1 },
  }
  if (!mountOn) return base
  const host = mountOn === 'uno' ? 'uno' : partId
  const offer = findMountOffer(host === 'uno' ? 'uno' : partId, 'arduino_r3', partCatalog)!
  return { ...base, transform: mountedTransform({ transform: base.transform }, offer), mount: { hostId: mountOn, header: 'arduino_r3' } }
}

describe('Ethernet shield mounting (9.12)', () => {
  it('declares the SPI pins it uses and a pass-through header', () => {
    const spec = partCatalog.get('shield_ethernet')!.mount!
    expect(spec.header).toBe('arduino_r3')
    expect(spec.passThrough).toBe(true)
    expect(Object.keys(spec.uses ?? {}).sort()).toEqual(['D10', 'D11', 'D12', 'D13'])
  })

  it('is fine alone on an Uno', () => {
    const parts = [part('uno-1', 'uno'), part('eth', 'shield_ethernet', 'uno-1')]
    expect(checkMounts(parts, partCatalog)).toEqual([])
  })

  it('reports a pin conflict with another shield that uses D10', () => {
    const parts = [
      part('uno-1', 'uno'),
      part('eth', 'shield_ethernet', 'uno-1'),
      part('lcd', 'shield_lcd_keypad', 'eth'),
    ]
    const problems = checkMounts(parts, partCatalog)
    const conflict = problems.find((p) => p.code === 'mount_pin_conflict')
    expect(conflict?.message).toMatch(/shield_lcd_keypad|lcd/)
    expect(conflict?.message).toContain('D10')
    expect([...(conflict?.partIds ?? [])].sort()).toEqual(['eth', 'lcd'])
  })

  it('the motor shield (servo header on D10) conflicts too', () => {
    const parts = [
      part('uno-1', 'uno'),
      part('eth', 'shield_ethernet', 'uno-1'),
      part('motor', 'shield_motor_l293d', 'eth'),
    ]
    const conflict = checkMounts(parts, partCatalog).find((p) => p.code === 'mount_pin_conflict')
    expect(conflict?.message).toContain('D10')
  })
})
