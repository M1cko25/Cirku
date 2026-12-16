import { describe, expect, it } from 'vitest'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Object3D, type Material } from 'three'
import {
  applyBenchSupplyVisual,
  findBenchSupplyControl,
  formatSevenSegAmps,
  formatSevenSegVolts,
  sevenSegCells,
} from './benchSupplyVisuals'

function mesh(name: string): Mesh {
  const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial())
  m.name = name
  return m
}

describe('bench supply visuals', () => {
  it('formats the 4-digit readouts', () => {
    expect(formatSevenSegVolts(5)).toBe('05.00')
    expect(formatSevenSegVolts(12.345)).toBe('12.35')
    expect(formatSevenSegVolts(120)).toBe('99.99')
    expect(formatSevenSegAmps(0.0136)).toBe('0.014')
    expect(formatSevenSegAmps(-1)).toBe('0.000')
  })

  it('splits text into digit cells with decimal points', () => {
    const cells = sevenSegCells('05.00')
    expect(cells).toHaveLength(4)
    expect(cells[1]).toEqual({ segments: 'acdfg', dp: true })
    expect(cells[0]!.segments).toBe('abcdef')
  })

  it('lights CV / CC / OUTPUT and turns the knobs', () => {
    const root = new Group()
    const cv = mesh('light_cv')
    const cc = mesh('light_cc')
    const out = mesh('light_output')
    const knob = new Object3D()
    knob.name = 'ctrl_voltage'
    root.add(cv, cc, out, knob)
    const cloned: Material[] = []
    const found = applyBenchSupplyVisual(
      root,
      {
        voltageText: '05.00',
        currentText: '0.014',
        mode: 'cc',
        outputOn: true,
        voltageKnob: 1,
        currentKnob: 0,
      },
      cloned,
      [],
    )
    expect(found).toBe(true)
    expect((cv.material as MeshStandardMaterial).emissiveIntensity).toBe(0)
    expect((cc.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(0)
    expect((out.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(0)
    expect(knob.rotation.z).toBeCloseTo((-135 * Math.PI) / 180, 6)
  })

  it('finds the control a hit object belongs to', () => {
    const ctrl = new Group()
    ctrl.name = 'ctrl_output'
    const child = new Object3D()
    ctrl.add(child)
    expect(findBenchSupplyControl(child)).toBe('output')
    expect(findBenchSupplyControl(new Object3D())).toBeNull()
  })
})
