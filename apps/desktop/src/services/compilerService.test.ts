import { describe, expect, it, vi } from 'vitest'
import { BLINK_ATMEGA328P_HEX } from '@cirku/emulators'
import { createMockPlatform } from '@cirku/ui'
import {
  compileArduinoSketch,
  createSketchCompileCache,
  decodeWasmFirmware,
  DEFAULT_BLINK_SKETCH,
  defaultSketchFor,
  DEFAULT_ESP8266_BLINK_SKETCH,
  ESP32_HAL_FQBN,
  ESP8266_HAL_FQBN,
  getArduinoBoardSpec,
  isEsp32HalFqbn,
  formatCompileSummary,
  hashSketchSource,
  parseCompilerDiagnostics,
  validateUploadedHex,
} from './compilerService'

describe('ESP8266 boards', () => {
  it('have HAL specs with the ESP8266 language label', () => {
    for (const partId of ['esp8266_nodemcu', 'esp01']) {
      const spec = getArduinoBoardSpec(partId)
      expect(spec).toMatchObject({
        fqbn: ESP8266_HAL_FQBN,
        mcu: 'esp8266-hal',
        languageLabel: 'Arduino C++ · ESP8266 (HAL, behavioural)',
      })
    }
    expect(isEsp32HalFqbn(ESP8266_HAL_FQBN)).toBe(true)
  })

  it('start with an active-LOW Blink on LED_BUILTIN; other boards keep the Uno blink', () => {
    expect(defaultSketchFor('esp01')).toBe(DEFAULT_ESP8266_BLINK_SKETCH)
    expect(DEFAULT_ESP8266_BLINK_SKETCH).toContain('digitalWrite(LED_BUILTIN, LOW); // LED on')
    expect(defaultSketchFor('uno')).toContain('pin 13')
    expect(defaultSketchFor('esp32_devkit_v1')).toContain('pin 13')
  })
})

describe('compilerService', () => {
  it('parses GCC / arduino-cli error and warning lines accurately', () => {
    const stderr = [
      "C:\\Users\\dev\\AppData\\Local\\Cirku\\builds\\123\\sketch\\sketch.ino: In function 'void loop()':",
      "C:\\Users\\dev\\AppData\\Local\\Cirku\\builds\\123\\sketch\\sketch.ino:7:3: error: 'badFn' was not declared in this scope",
      "/tmp/sketch/sketch.ino:11:9: warning: unused variable 'n'",
    ].join('\n')

    const diags = parseCompilerDiagnostics(stderr, 'sketch.ino')
    expect(diags).toEqual([
      {
        file: 'sketch.ino',
        line: 7,
        column: 3,
        severity: 'error',
        message: "'badFn' was not declared in this scope",
      },
      {
        file: 'sketch.ino',
        line: 11,
        column: 9,
        severity: 'warning',
        message: "unused variable 'n'",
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

  it('carries an ESP32 HAL build as wasm:<base64> firmware and caches it', async () => {
    const platform = createMockPlatform()
    const wasm = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
    const spy = vi.spyOn(platform, 'compileSketch').mockResolvedValue({
      success: true,
      cached: false,
      durationMs: 900,
      hex: null,
      wasmBase64: btoa(String.fromCharCode(...wasm)),
      sizeBytes: wasm.length,
      diagnostics: [],
      stdout: '',
      stderr: '',
    })
    const cache = createSketchCompileCache()
    const first = await compileArduinoSketch({
      platform,
      fqbn: ESP32_HAL_FQBN,
      source: 'void setup() {}\nvoid loop() {}\n',
      sketchName: 'esp.ino',
      cache,
    })
    expect(spy).toHaveBeenCalledWith({
      fqbn: ESP32_HAL_FQBN,
      source: 'void setup() {}\nvoid loop() {}\n',
      sketchName: 'esp.ino',
    })
    expect(first.hex?.startsWith('wasm:')).toBe(true)
    expect(first.wasmBase64).toBeNull()
    expect(decodeWasmFirmware(first.hex!)).toEqual(wasm)

    const second = await compileArduinoSketch({
      platform,
      fqbn: ESP32_HAL_FQBN,
      source: 'void setup() {}\nvoid loop() {}\n',
      cache,
    })
    expect(second.cached).toBe(true)
    expect(spy).toHaveBeenCalledTimes(1)
  })

  it('parses clang diagnostics from ESP32 HAL builds', async () => {
    const stderr = [
      "esp.ino:12:5: error: use of undeclared identifier 'foo'",
      '   12 |     foo();',
      '      |     ^',
      "esp.ino:3:7: warning: unused variable 'x' [-Wunused-variable]",
      'WiFi.h:40:3: note: candidate function not viable',
      'error: sub-compilation of libc++ failed',
    ].join('\n')
    const platform = createMockPlatform()
    vi.spyOn(platform, 'compileSketch').mockResolvedValue({
      success: false,
      cached: false,
      durationMs: 300,
      hex: null,
      sizeBytes: null,
      diagnostics: [],
      stdout: '',
      stderr,
    })
    const result = await compileArduinoSketch({
      platform,
      fqbn: ESP32_HAL_FQBN,
      source: 'void setup() {}',
      sketchName: 'esp.ino',
    })
    expect(result.diagnostics).toEqual([
      {
        file: 'esp.ino',
        line: 12,
        column: 5,
        severity: 'error',
        message: "use of undeclared identifier 'foo'",
      },
      {
        file: 'esp.ino',
        line: 3,
        column: 7,
        severity: 'warning',
        message: "unused variable 'x' [-Wunused-variable]",
      },
    ])
  })

  it('reports that ESP32 HAL builds need the desktop app in mock mode', async () => {
    const result = await compileArduinoSketch({
      platform: createMockPlatform(),
      fqbn: ESP32_HAL_FQBN,
      source: 'void setup() {}\nvoid loop() {}\n',
      sketchName: 'esp.ino',
    })
    expect(result.success).toBe(false)
    expect(result.hex).toBeNull()
    expect(result.diagnostics[0]?.message).toMatch(/needs the desktop app/)
  })
})
