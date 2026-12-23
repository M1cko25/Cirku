// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'
import type { FireState } from '@cirku/sim-core'
import {
  buildTemplate,
  disposeTemplateRuns,
  startTemplate,
  templateConfig,
} from './templateHarness'

afterEach(disposeTemplateRuns)

describe('fire alarm template', () => {
  it('sees the fire, sounds the buzzer, and the pump puts it out', async () => {
    const doc = buildTemplate('fire-alarm')
    // A fast start keeps the test short; the template itself waits 5 s.
    doc.environment.fire!.items![0]!.delaySec = 1
    const cfg = templateConfig(doc, { 'uno-1': 'fire-alarm-uno.hex' })
    const run = await startTemplate(cfg)
    let fire: FireState | null = null
    let beeped = false
    const take = run.core.takeSnapshot.bind(run.core)
    run.core.takeSnapshot = () => {
      const snap = take()
      if (snap.fire) fire = snap.fire
      return snap
    }
    const burning = () => fire?.items['fire-1']?.burning
    const pumping = () => run.visual<{ energized?: boolean }>('relay-1')?.energized

    run.step(700)
    expect(burning()).toBe(false)
    expect(run.serial('uno-1')).toContain('no flame no smoke')

    run.step(1500, () => {
      beeped ||= Boolean(run.visual<{ active?: boolean }>('buzzer-1')?.active)
    })
    expect(burning()).toBe(true)
    expect(run.serial('uno-1')).toMatch(/FLAME SMOKE \d+ pump ON/)
    expect(pumping()).toBe(true)
    expect(beeped).toBe(true)

    for (let i = 0; i < 40 && burning(); i++) run.step(1000)
    expect(burning()).toBe(false)
    run.step(6000)
    expect(pumping()).toBe(false)
  }, 120_000)
})
