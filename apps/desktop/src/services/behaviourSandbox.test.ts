import { describe, expect, it } from 'vitest'
import { runInNewContext } from 'node:vm'
import { buildSandboxWorkerSource, type SandboxResult } from './behaviourSandbox'

function runSource(script: string, pins: string[]): SandboxResult[] {
  const messages: SandboxResult[] = []
  const self: Record<string, unknown> = {
    postMessage: (msg: SandboxResult) => messages.push(msg),
    fetch: () => 'network!',
    XMLHttpRequest: function XMLHttpRequest() {},
  }
  runInNewContext(buildSandboxWorkerSource(script, pins), { self })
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
    expect(runSource(GOOD, ['OUT', 'AO', 'GND'])).toEqual([{ ok: true }])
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
    expect(r).toEqual({ ok: true })
  })

  it('reports a missing create()', () => {
    expect(runSource('module.exports = {}', ['A'])).toEqual([
      { ok: false, message: 'module.exports.create(ctx) is missing' },
    ])
  })
})
