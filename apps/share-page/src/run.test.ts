import { afterEach, describe, expect, it, vi } from 'vitest'
import { createEmptyProject } from '@cirku/project-format'
import { createRun, type Run } from './run'

// No Worker in Node, so the simulation runs in this process.
const doc = createEmptyProject({ id: 'p1', now: '2026-12-24T00:00:00.000Z', name: 'Test' })
const at = { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 } as const
for (const [id, partId, properties] of [
  ['btn', 'button_6x6', {}],
  ['touch', 'touch_ttp223', { mode: 'toggle' }],
  ['pot', 'potentiometer', { angle_deg: 27 }],
] as const) {
  doc.parts.push({
    id,
    partId,
    name: id,
    transform: structuredClone(at) as never,
    properties: { ...properties },
    pinLabels: {},
  })
}

let run: Run
afterEach(() => run.stop())

describe('createRun', () => {
  it('runs, pauses, continues and goes back to the start on Stop', async () => {
    run = createRun(doc, [])
    await run.play()
    expect(run.state.status).toBe('running')
    await vi.waitFor(() => expect(run.state.timeNs).toBeGreaterThan(0n))
    run.pause()
    expect(run.state.status).toBe('paused')
    await run.play()
    expect(run.state.status).toBe('running')
    run.stop()
    expect(run.state).toMatchObject({ status: 'idle', timeNs: 0n, error: '' })
  })

  it('works buttons only while running, and keeps knobs after Stop', async () => {
    run = createRun(doc, [])
    run.pressButton('btn', true)
    expect(run.livePart('btn').pressed).toBe(false)
    expect(run.livePart('pot').potRatio).toBeCloseTo(0.1)
    await run.play()
    run.pressButton('btn', true)
    expect(run.livePart('btn').pressed).toBe(true)
    run.touch('touch', true)
    run.touch('touch', false)
    expect(run.state.touched.has('touch')).toBe(true)
    run.turnPot('pot', 2)
    run.stop()
    expect(run.livePart('btn').pressed).toBe(false)
    expect(run.livePart('pot').potRatio).toBe(1)
  })

  it('does not come back to life when stopped while starting', async () => {
    run = createRun(doc, [])
    const starting = run.play()
    run.stop()
    await starting
    expect(run.state.status).toBe('idle')
  })
})
