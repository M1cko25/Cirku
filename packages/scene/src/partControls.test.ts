import { Group, Mesh, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { partControlSchema } from '@cirku/parts/sdk'
import { applyKnobs, applyPressedControls, findControlHit } from './partControls'

function node(name: string, x: number, y: number, z: number, turn = 0) {
  const m = new Mesh()
  m.name = name
  m.position.set(x, y, z)
  m.rotation.y = turn
  return m
}
const knob = (id: string, n: string, ratio = 0.5) => ({ id, label: id, node: n, ratio })
const spot = (featureId: string, x: number) => ({
  featureId,
  position: [x, 0.005, 0],
  sizeMm: [6, 6],
  rotationDeg: 0,
})
const button = partControlSchema.parse({
  kind: 'button',
  id: 'up',
  label: 'Up',
  spot: spot('b1', 0.02),
})
const slider = partControlSchema.parse({
  kind: 'slider',
  id: 'vol',
  label: 'Volume',
  min: 0,
  max: 10,
  start: 5,
  spot: spot('rv1', -0.02),
})

describe('controls on the model', () => {
  it('turns a screw both ways from where the model has it, and does not drift', () => {
    const root = new Group()
    const screw = node('ctrl_delay', 0, 0, 0, Math.PI / 2)
    root.add(screw)
    const dir = () => new Vector3(0, 0, 1).applyQuaternion(screw.quaternion)
    const rest = dir()
    applyKnobs(root, [knob('delay', 'ctrl_delay', 1)])
    expect(dir().angleTo(rest)).toBeCloseTo((135 * Math.PI) / 180, 5)
    applyKnobs(root, [knob('delay', 'ctrl_delay', 0.25)])
    applyKnobs(root, [knob('delay', 'ctrl_delay', 0.5)])
    expect(dir().angleTo(rest)).toBeCloseTo(0, 5)
  })

  it('sinks a pressed cap and lets it up again', () => {
    const root = new Group()
    const cap = node('ctrl_b1', 0, 0.005, 0)
    root.add(cap)
    applyPressedControls(root, [button], ['up'])
    applyPressedControls(root, [button], ['up'])
    expect(cap.position.y).toBeCloseTo(0.004)
    applyPressedControls(root, [button], [])
    expect(cap.position.y).toBeCloseTo(0.005)
  })

  it('finds the nearest screw, buttons and sliders on a moved, turned part', () => {
    const root = new Group()
    root.position.set(1, 0, 2)
    root.rotation.y = 1
    root.add(node('ctrl_sensitivity', 0, 0, 0.003), node('ctrl_delay', 0, 0, -0.003))
    root.updateMatrixWorld(true)
    const knobs = [knob('sensitivity', 'ctrl_sensitivity'), knob('delay', 'ctrl_delay')]
    const at = (x: number, y: number, z: number) => root.localToWorld(new Vector3(x, y, z))
    expect(findControlHit(root, at(0, 0, -0.002), knobs, [])).toMatchObject({
      knob: { id: 'delay' },
    })
    expect(findControlHit(root, at(0.01, 0, 0), knobs, [])).toBeNull()
    const own = [{ id: 'vol', label: 'Volume', node: 'ctrl_rv1', ratio: 0.5 }]
    expect(findControlHit(root, at(0.021, 0.005, 0.001), own, [button, slider])).toMatchObject({
      control: { id: 'up' },
    })
    expect(findControlHit(root, at(-0.021, 0.005, 0), own, [button, slider])).toMatchObject({
      kind: 'knob',
      knob: { id: 'vol' },
    })
  })
})
