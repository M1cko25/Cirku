import { describe, expect, it } from 'vitest'
import { tipPosition } from './tipPosition'

const vp = { width: 1280, height: 800 }
describe('tipPosition', () => {
  it('sits right of a left rail and below a top-bar button', () => {
    expect(tipPosition({ x: 0, y: 40, width: 56, height: 600 }, 'right', vp)).toEqual({
      left: 66,
      top: 48,
    })
    const below = tipPosition({ x: 600, y: 4, width: 80, height: 30 }, 'bottom', vp)
    expect(below.top).toBe(44)
  })
  it('stays inside the window', () => {
    const p = tipPosition({ x: 1250, y: 4, width: 30, height: 30 }, 'bottom', vp)
    expect(p.left + 256).toBeLessThanOrEqual(1280)
    expect(tipPosition({ x: 0, y: 790, width: 10, height: 10 }, 'top', vp).top).toBeLessThanOrEqual(
      662,
    )
  })
})
