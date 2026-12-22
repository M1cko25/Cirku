import { describe, expect, it } from 'vitest'
import { runInNewContext } from 'node:vm'
import type { PartControl } from '@cirku/parts/sdk'
import { buildSandboxWorkerSource, type SandboxResult } from './behaviourSandbox'

function runSource(script: string, pins: string[], controls: PartControl[] = []): SandboxResult[] {
  const messages: SandboxResult[] = []
  const self: Record<string, unknown> = {
    postMessage: (msg: SandboxResult) => messages.push(msg),
    fetch: () => 'network!',
    XMLHttpRequest: function XMLHttpRequest() {},
  }
  runInNewContext(buildSandboxWorkerSource(script, pins, controls), { self })
  return messages
}

const GOOD = `
module.exports = {
  create(ctx) {
    let n = 0
    return {
      step(inputs) {
        n++
        return { pinDrives: { OUT: { mode: n % 2 ? 'output_high' : 'output_low' } }, analogVoltages: { AO: 1.5 } }
      },
      reset() { n = 0 },
    }
  },
}`

describe('behaviour script sandbox', () => {
  it('passes a well-behaved deterministic script', () => {
    const [r] = runSource(GOOD, ['OUT', 'AO', 'GND'])
    expect(r).toMatchObject({ ok: true })
    expect(r).toHaveProperty('summary.drives', [
      { pin: 'OUT', value: 'output_low' },
      { pin: 'AO', value: '1.5 V' },
    ])
  })

  it('rejects scripts that drive unknown pins', () => {
    const [r] = runSource(GOOD, ['AO'])
    expect(r).toEqual({ ok: false, message: 'step() drives unknown pin "OUT"' })
  })

  it('rejects non-deterministic scripts', () => {
    const [r] = runSource(
      `let k = 0; module.exports = { create() { k++; const s = k; return { step() { return { analogVoltages: { AO: s } } } } } }`,
      ['AO'],
    )
    expect(r?.ok).toBe(false)
  })

  it('hides network APIs from the script', () => {
    const [r] = runSource(
      `module.exports = { create() { if (typeof fetch !== 'undefined' || typeof XMLHttpRequest !== 'undefined' || typeof self !== 'undefined') throw new Error('net visible'); return { step() {} } } }`,
      ['A'],
    )
    expect(r).toMatchObject({ ok: true })
  })

  it('allows seeded Math.random', () => {
    const [r] = runSource(
      `module.exports = { create() { return { step(i) { return { analogVoltages: { A: Math.random() * 5 } } } } } }`,
      ['A'],
    )
    expect(r).toMatchObject({ ok: true })
  })

  it('reads: lists the pins the script read and tells the line of an error', () => {
    const [ok] = runSource(
      `module.exports = { create() { return { step(i) { return { pinDrives: { O: { mode: i.pins.S.digital ? 'output_high' : 'output_low' } } } } } } }`,
      ['S', 'O'],
    )
    expect(ok).toHaveProperty('summary.reads', ['S'])
    const [bad] = runSource(
      `module.exports = { create() {\n  return { step() {\n    throw new Error('oops')\n  } }\n} }`,
      ['S'],
    )
    expect(bad).toEqual({ ok: false, message: 'oops (line 3)' })
  })

  it('reports a missing create()', () => {
    expect(runSource('module.exports = {}', ['A'])).toEqual([
      { ok: false, message: 'module.exports.create(ctx) is missing' },
    ])
  })
})

describe('controls in the sandbox test', () => {
  const controls = [
    { kind: 'button', id: 'up', label: 'Up', action: { kind: 'script' } },
    { kind: 'tap', id: 'card', label: 'Card', objects: [{ name: 'Blue', value: 'A1' }] },
  ] as PartControl[]

  it('works every control once and lists the ones the script reads', () => {
    const script = `module.exports = { create() { let seen = 0; return { step(i) {
      if (i.controls.card === 'A1') seen = 1
      return { analogVoltages: { AO: seen } }
    } } } }`
    const [r] = runSource(script, ['AO'], controls)
    expect(r).toMatchObject({
      ok: true,
      summary: { controls: ['card'], drives: [{ pin: 'AO', value: '1 V' }] },
    })
  })

  it('reports a script that breaks when a button is pressed', () => {
    const [r] = runSource(
      `module.exports = { create() { return { step(i) { if (i.controls.up) throw new Error('boom') } } } }`,
      ['AO'],
      controls,
    )
    expect(r).toMatchObject({ ok: false })
    expect((r as { message: string }).message).toContain('boom')
  })
})
