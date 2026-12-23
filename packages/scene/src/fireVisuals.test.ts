import { createFireItem, fireBoxes, type FireItem } from '@cirku/project-format'
import {
  BoxGeometry,
  type InstancedBufferGeometry,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Vector3,
} from 'three'
import { describe, expect, it } from 'vitest'
import {
  FIRE_PUFFS,
  FireView,
  setModelCharred,
  type ViewportFire,
  type ViewportFireItemState,
} from './fireVisuals'

const make = (kind: FireItem['kind'], id: string = kind, x = 0) =>
  createFireItem({ id, kind, existing: [], position: [x, 0, 0] })
const lit: ViewportFireItemState = { burning: true, level: 1, smoke: 0.5, heat: 0, burnt: false }

function fire(items: FireItem[], states: Record<string, ViewportFireItemState> | null) {
  const boxes = fireBoxes({
    environment: { fire: { items } } as never,
    scene: { models: [] },
  })
  return {
    items,
    boxes,
    state: states && { items: states, ceilingPpm: 0, tablePpm: 0 },
    paused: false,
    selectedItemId: null,
  } satisfies ViewportFire
}

/** Quads the graphics card gets: flames first, then smoke. */
const puffs = (view: FireView) =>
  view.root.children
    .filter(
      (c): c is Mesh<InstancedBufferGeometry> =>
        'isInstancedBufferGeometry' in ((c as Mesh).geometry ?? {}),
    )
    .map((m) => (m.visible ? m.geometry.instanceCount : 0))

describe('fire in the 3D view', () => {
  it('draws no flames or smoke before a run, and none after Stop', () => {
    const view = new FireView()
    view.update(fire([make('fire')], null))
    expect(puffs(view)).toEqual([0, 0])
    expect(view.targets()).toHaveLength(1)
    view.update(fire([make('fire')], { fire: lit }))
    expect(puffs(view).every((n) => n > 0)).toBe(true)
    view.update(fire([make('fire')], null))
    expect(puffs(view)).toEqual([0, 0])
    view.update(null)
    expect(view.targets()).toHaveLength(0)
    view.dispose()
  })

  it.each(['high', 'medium', 'low'] as const)(
    'keeps to the limit on %s with eight fires',
    (level) => {
      const view = new FireView(level)
      const items = Array.from({ length: 8 }, (_, i) => make('fire', `f${i}`, i))
      view.update(fire(items, Object.fromEntries(items.map((i) => [i.id, lit]))))
      const limit = FIRE_PUFFS[level]
      const [flames, smoke] = puffs(view) as [number, number]
      expect(flames).toBeLessThanOrEqual(limit.flames)
      expect(flames).toBeGreaterThanOrEqual(16)
      expect(smoke).toBeLessThanOrEqual(limit.smoke + limit.haze)
      view.dispose()
    },
  )

  it('the light exists from the first fire on, never without fire and never on Low', () => {
    const lights = (view: FireView) =>
      view.root.children.filter((c): c is PointLight => c instanceof PointLight)
    const view = new FireView()
    view.update(null)
    expect(lights(view)).toHaveLength(0)
    view.update(fire([make('fire')], null))
    expect(lights(view)[0]!.intensity).toBe(0)
    view.update(fire([make('fire')], { fire: lit }))
    expect(lights(view)[0]!.intensity).toBeGreaterThan(0)
    view.setGraphics('low')
    expect(lights(view)).toHaveLength(0)
    view.dispose()
  })

  it('a selected fire shows its reach, and that is not part of a camera picture', () => {
    const view = new FireView()
    view.update({ ...fire([make('fire')], null), selectedItemId: 'fire' })
    expect(view.furniture()).toHaveLength(2)
    view.setDrag('fire', new Vector3(1, 0, 0))
    expect(view.furniture()[0]!.position.x).toBe(1)
    view.update({ ...fire([make('smoke')], null), selectedItemId: 'smoke' })
    expect(view.furniture()).toHaveLength(1)
    view.dispose()
  })
})

describe('burnt models', () => {
  it('get darker on their own material and come back clean', () => {
    const shared = new MeshStandardMaterial({ color: '#ffffff' })
    const mesh = new Mesh(new BoxGeometry(), shared)
    setModelCharred(mesh, 0.5)
    expect(mesh.material).not.toBe(shared)
    expect(mesh.material.color.r).toBeLessThan(0.7)
    setModelCharred(mesh, 1)
    expect(mesh.material.color.r).toBeLessThan(0.05)
    expect(shared.color.r).toBe(1)
    setModelCharred(mesh, 0)
    expect(mesh.material).toBe(shared)
  })
})
