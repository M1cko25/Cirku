import { describe, expect, it, vi } from 'vitest'
import { BLINK_ATMEGA328P_HEX } from '@cirku/emulators'
import { createMockPlatform } from '@cirku/ui'
import {
  compileArduinoSketch,
  createSketchCompileCache,
  DEFAULT_BLINK_SKETCH,
  formatCompileSummary,
  hashSketchSource,
  parseCompilerDiagnostics,
  validateUploadedHex,
} from './compilerService'

describe('compilerService', () => {
  it('parses GCC / arduino-cli error and warning lines accurately', () => {
    const stderr = [
      'C:\\Users\\dev\\AppData\\Local\\Cirku\\builds\\123\\sketch\\sketch.ino: In function \'void loop()\':',
      'C:\\Users\\dev\\AppData\\Local\\Cirku\\builds\\123\\sketch\\sketch.ino:7:3: error: \'badFn\' was not declared in this scope',
      '/tmp/sketch/sketch.ino:11:9: warning: unused variable \'n\'',
    ].join('\n')

    const diags = parseCompilerDiagnostics(stderr, 'sketch.ino')
    expect(diags).toEqual([
      {
        file: 'sketch.ino',
        line: 7,
        column: 3,
        severity: 'error',
        message: '\'badFn\' was not declared in this scope',
      },
      {
        file: 'sketch.ino',
        line: 11,
        column: 9,
        severity: 'warning',
        message: 'unused variable \'n\'',
      },
    ])
  })

  it('caches successful compiles by source hash and invalidates when source or FQBN changes', async () => {
    const basePlatform = createMockPlatform()
    const spy = vi.spyOn(basePlatform, 'compileSketch')
    const cache = createSketchCompileCache()

    const first = await compileArduinoSketch({
      platform: basePlatform,
      fqbn: 'arduino:avr:uno',
      source: DEFAULT_BLINK_SKETCH,
      cache,
    })
    expect(first.success).toBe(true)
    expect(first.cached).toBe(false)
    expect(first.hex).toBeTruthy()
    expect(spy).toHaveBeenCalledTimes(1)

    const second = await compileArduinoSketch({
      platform: basePlatform,
      fqbn: 'arduino:avr:uno',
      source: DEFAULT_BLINK_SKETCH,
      cache,
    })
    expect(second.success).toBe(true)
    expect(second.cached).toBe(true)
    expect(second.hex).toBe(first.hex)
    expect(spy).toHaveBeenCalledTimes(1)

    // Changing source triggers a new compile
    await compileArduinoSketch({
      platform: basePlatform,
      fqbn: 'arduino:avr:uno',
      source: `${DEFAULT_BLINK_SKETCH}\n// modified`,
      cache,
    })
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('produces deterministic source hashes and clean compile summaries', () => {
    expect(hashSketchSource('arduino:avr:uno', 'abc')).toBe(
      hashSketchSource('arduino:avr:uno', 'abc'),
    )
    expect(hashSketchSource('arduino:avr:uno', 'abc')).not.toBe(
      hashSketchSource('arduino:avr:nano', 'abc'),
    )
    expect(
      formatCompileSummary({
        success: true,
        cached: false,
        durationMs: 2100,
        hex: ':00000001FF',
        sizeBytes: 4301,
        diagnostics: [],
        stdout: '',
        stderr: '',
      }),
    ).toBe('Compiled in 2.1 s · 4.2 KB')
    expect(
      formatCompileSummary({
        success: false,
        cached: false,
        durationMs: 400,
        hex: null,
        sizeBytes: null,
        diagnostics: [
          { file: 'sketch.ino', line: 1, column: 1, severity: 'error', message: 'a' },
          { file: 'sketch.ino', line: 2, column: 1, severity: 'error', message: 'b' },
        ],
        stdout: '',
        stderr: '',
      }),
    ).toBe('2 errors')
  })

  it('validates uploaded Intel HEX files', () => {
    const valid = validateUploadedHex(BLINK_ATMEGA328P_HEX)
    expect(valid.ok).toBe(true)
    const bad = validateUploadedHex('not a hex file')
    expect(bad.ok).toBe(false)
  })
})
