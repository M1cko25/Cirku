import { describe, expect, it } from 'vitest'
import { KNOWN_THROUGH_HOLE_PINS } from './breadboard'
import { createDefaultBehaviourRegistry } from './behaviours'
import { partCatalog } from './index'

/* 9.14: the Pi HAT manifests agree with the Pi header, the breakout legs and the behaviours. */

const HATS = ['hat_sense', 'hat_relay_3ch', 'hat_motor_pca9685', 'hat_gpio_breakout']

describe('Raspberry Pi HATs (9.14)', () => {
  it.each(HATS)('%s declares the pi_40pin header and only uses real Pi pins', (id) => {
    const manifest = partCatalog.get(id)!
    expect(manifest.mount?.header).toBe('pi_40pin')
    const pi = partCatalog.get('pi4b')!
    const pi5 = partCatalog.get('pi5')!
    for (const pin of manifest.mount!.headerPins) {
      expect(pi.pins.some((p) => p.id === pin), `${id}: ${pin} on pi4b`).toBe(true)
      expect(pi5.pins.some((p) => p.id === pin), `${id}: ${pin} on pi5`).toBe(true)
      expect(manifest.pins.some((p) => p.id === pin), `${id} own pin ${pin}`).toBe(true)
    }
    expect(manifest.info?.function).toBeTruthy()
  })

  it('the breakout is a ribbon: all 40 header pins, 40 breadboard legs in two rows 7.62 mm apart', () => {
    const manifest = partCatalog.get('hat_gpio_breakout')!
    expect(manifest.mount?.ribbon).toBe(true)
    expect(manifest.mount?.headerPins).toHaveLength(40)
    const legs = KNOWN_THROUGH_HOLE_PINS.hat_gpio_breakout!
    expect(legs).toHaveLength(40)
    expect(new Set(legs.map((l) => l.pinId)).size).toBe(40)
    expect(new Set(legs.map((l) => l.z))).toEqual(new Set([0.00381, -0.00381]))
    // odd physical pins (1, 3, ...) first row, even pins second row, pin n and n+1 in one column
    const at = (id: string) => legs.find((l) => l.pinId === id)!
    expect(at('GPIO17').x).toBe(at('GPIO18').x)
    expect(at('GPIO17').z).not.toBe(at('GPIO18').z)
    expect(at('GPIO2').x - at('3V3_1').x).toBeCloseTo(0.00254, 6)
    // every leg id is a pin of the manifest
    for (const leg of legs) expect(manifest.pins.some((p) => p.id === leg.pinId)).toBe(true)
  })

  it('the Sense HAT, the relay HAT and the motor HAT have behaviours; the breakout does not need one', () => {
    const registry = createDefaultBehaviourRegistry()
    for (const id of ['hat_sense', 'hat_relay_3ch', 'hat_motor_pca9685']) {
      expect(registry.has(id), id).toBe(true)
    }
    expect(registry.has('hat_gpio_breakout')).toBe(false)
  })

  it('the relay HAT uses BCM 26, 20 and 21 and a motor HAT terminal exists per motor', () => {
    expect(partCatalog.get('hat_relay_3ch')!.mount!.uses).toEqual({
      GPIO26: 'relay K1',
      GPIO20: 'relay K2',
      GPIO21: 'relay K3',
    })
    const motor = partCatalog.get('hat_motor_pca9685')!
    for (const pin of ['VM', 'VM_GND', 'M1_A', 'M1_B', 'M2_A', 'M2_B']) {
      expect(motor.pins.some((p) => p.id === pin), pin).toBe(true)
    }
  })
})
