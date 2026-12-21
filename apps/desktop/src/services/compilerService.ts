import {
  BLINK_ATMEGA328P_HEX,
  parseIntelHexInto,
  SERIAL_HELLO_ATMEGA328P_HEX,
} from '@cirku/emulators'
import type { CompileDiagnostic, CompileSketchResult, Platform } from '@cirku/ui'
import type { SimBoardMcu } from '@/sim/simTypes'

export interface ArduinoBoardSpec {
  readonly partId: string
  readonly fqbn: string
  readonly mcu: SimBoardMcu
  readonly label: string
  readonly languageLabel: string
}

/** Builds for this FQBN go to the bundled HAL compiler instead of arduino-cli (ADR-046). */
export const ESP32_HAL_FQBN = 'cirku:esp32hal:devkit'

/** The ESP8266 (NodeMCU, ESP-01) on the same HAL, built with -DCIRKU_ESP8266 (ADR-054). */
export const ESP8266_HAL_FQBN = 'cirku:esp8266hal:nodemcu'

export function isEsp32HalFqbn(fqbn: string): boolean {
  return fqbn === ESP32_HAL_FQBN || fqbn === ESP8266_HAL_FQBN
}

/** Arduino AVR boards supported in Phase 2 local compile & simulation. */
export const ARDUINO_BOARD_SPECS: Readonly<Record<string, ArduinoBoardSpec>> = {
  uno: {
    partId: 'uno',
    fqbn: 'arduino:avr:uno',
    mcu: 'atmega328p',
    label: 'Uno',
    languageLabel: 'Arduino C++ · Uno',
  },
  nano: {
    partId: 'nano',
    fqbn: 'arduino:avr:nano',
    mcu: 'atmega328p',
    label: 'Nano',
    languageLabel: 'Arduino C++ · Nano',
  },
  pro_mini: {
    partId: 'pro_mini',
    fqbn: 'arduino:avr:pro',
    mcu: 'atmega328p',
    label: 'Pro Mini',
    languageLabel: 'Arduino C++ · Pro Mini',
  },
  mega2560: {
    partId: 'mega2560',
    fqbn: 'arduino:avr:mega',
    mcu: 'atmega2560',
    label: 'Mega 2560',
    languageLabel: 'Arduino C++ · Mega 2560',
  },
  // Step 5.1: arduino-pico core (installed on first use), .uf2 firmware on rp2040js (ADR-044).
  pico: {
    partId: 'pico',
    fqbn: 'rp2040:rp2040:rpipico',
    mcu: 'rp2040',
    label: 'Pico',
    languageLabel: 'Arduino C++ · Pico',
  },
  // The Pico W runs the same RP2040 emulator. It builds with the plain Pico variant: the Pico W
  // variant starts the CYW43 Wi-Fi chip at boot, which is not emulated and would stall the board.
  // So GPIO, ADC, UART and I2C work; Wi-Fi and the Wi-Fi chip's LED (WL_GPIO0) do not yet.
  pico_w: {
    partId: 'pico_w',
    fqbn: 'rp2040:rp2040:rpipico',
    mcu: 'rp2040',
    label: 'Pico W',
    languageLabel: 'Arduino C++ · Pico W (no Wi-Fi yet)',
  },
  // Step 5.2: the sketch is built against the Cirku HAL into WebAssembly by the bundled compiler
  // (ADR-046); "behavioural" fidelity. The FQBN is Cirku's own, not an arduino-cli core.
  esp32_devkit_v1: {
    partId: 'esp32_devkit_v1',
    fqbn: ESP32_HAL_FQBN,
    mcu: 'esp32-hal',
    label: 'ESP32 DevKit',
    languageLabel: 'Arduino C++ · ESP32 (HAL, behavioural)',
  },
  // The ESP32-CAM is the same HAL guest plus the esp_camera driver and the SD card (9.3, ADR-095).
  esp32_cam: {
    partId: 'esp32_cam',
    fqbn: ESP32_HAL_FQBN,
    mcu: 'esp32-hal',
    label: 'ESP32-CAM',
    languageLabel: 'Arduino C++ · ESP32-CAM (HAL, behavioural)',
  },
  // The ESP8266 boards run the same HAL guest with ESP8266 pins (ADR-054).
  esp8266_nodemcu: {
    partId: 'esp8266_nodemcu',
    fqbn: ESP8266_HAL_FQBN,
    mcu: 'esp8266-hal',
    label: 'NodeMCU ESP8266',
    languageLabel: 'Arduino C++ · ESP8266 (HAL, behavioural)',
  },
  esp01: {
    partId: 'esp01',
    fqbn: ESP8266_HAL_FQBN,
    mcu: 'esp8266-hal',
    label: 'ESP-01',
    languageLabel: 'Arduino C++ · ESP8266 (HAL, behavioural)',
  },
}

/**
 * RP2040 builds produce a .uf2 image, not Intel HEX. The build state keeps one opaque firmware
 * string per board, so a .uf2 travels as `uf2:<base64>` in the `hex` slot (ADR-044).
 */
export const UF2_FIRMWARE_PREFIX = 'uf2:'

export function isUf2Firmware(firmware: string): boolean {
  return firmware.startsWith(UF2_FIRMWARE_PREFIX)
}

export function decodeUf2Firmware(firmware: string): Uint8Array {
  if (!isUf2Firmware(firmware)) throw new Error('Firmware is not a .uf2 image')
  const binary = atob(firmware.slice(UF2_FIRMWARE_PREFIX.length))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** ESP32 HAL builds produce WebAssembly; it travels as `wasm:<base64>` like a .uf2. */
export const WASM_FIRMWARE_PREFIX = 'wasm:'

export function isWasmFirmware(firmware: string): boolean {
  return firmware.startsWith(WASM_FIRMWARE_PREFIX)
}

export function decodeWasmFirmware(firmware: string): Uint8Array {
  if (!isWasmFirmware(firmware)) throw new Error('Firmware is not a WebAssembly module')
  const binary = atob(firmware.slice(WASM_FIRMWARE_PREFIX.length))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * Custom boards "based on" a library board (step 3.9, e.g. gizDuino based on Uno) compile and run
 * as that board. Set by the customParts store.
 */
let customBoardAliases: ReadonlyMap<string, string> = new Map()

export function setCustomBoardAliases(aliases: ReadonlyMap<string, string>) {
  customBoardAliases = aliases
}

function resolveBoardPartId(partId: string): string {
  return Object.hasOwn(ARDUINO_BOARD_SPECS, partId)
    ? partId
    : (customBoardAliases.get(partId) ?? partId)
}

export function getArduinoBoardSpec(partId: string): ArduinoBoardSpec | null {
  return ARDUINO_BOARD_SPECS[resolveBoardPartId(partId)] ?? null
}

export function isArduinoBoardPartId(partId: string): boolean {
  return Object.hasOwn(ARDUINO_BOARD_SPECS, resolveBoardPartId(partId))
}

/** Default Blink sketch placed into every new Arduino board (Wiring and Running v1). */
export const DEFAULT_BLINK_SKETCH = `// Blink — toggles pin 13 (LED_BUILTIN) every 500 ms
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}
`

/** Blink for the ESP8266 boards: the built-in LED is GPIO2 and lights when the pin is LOW. */
export const DEFAULT_ESP8266_BLINK_SKETCH = `// Blink — toggles LED_BUILTIN (GPIO2, D4) every 500 ms. The ESP8266 LED is active LOW.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, LOW); // LED on
  delay(500);
  digitalWrite(LED_BUILTIN, HIGH); // LED off
  delay(500);
}
`

/** First sketch of an ESP32-CAM: starts the camera and prints the size of a picture. */
export const DEFAULT_ESP32_CAM_SKETCH = `// ESP32-CAM: take a picture and print its size. See examples/esp32-cam-stream for a live stream.
#include "esp_camera.h"

void setup() {
  Serial.begin(115200);
  camera_config_t config = {};
  config.ledc_channel = LEDC_CHANNEL_0;
  config.ledc_timer = LEDC_TIMER_0;
  config.pin_d0 = 5;
  config.pin_d1 = 18;
  config.pin_d2 = 19;
  config.pin_d3 = 21;
  config.pin_d4 = 36;
  config.pin_d5 = 39;
  config.pin_d6 = 34;
  config.pin_d7 = 35;
  config.pin_xclk = 0;
  config.pin_pclk = 22;
  config.pin_vsync = 25;
  config.pin_href = 23;
  config.pin_sccb_sda = 26;
  config.pin_sccb_scl = 27;
  config.pin_pwdn = 32;
  config.pin_reset = -1;
  config.xclk_freq_hz = 20000000;
  config.pixel_format = PIXFORMAT_JPEG;
  config.frame_size = FRAMESIZE_VGA;
  config.jpeg_quality = 12;
  config.fb_count = 1;
  if (esp_camera_init(&config) != ESP_OK) {
    Serial.println("Camera init failed");
    return;
  }
  camera_fb_t *fb = esp_camera_fb_get();
  if (fb) {
    Serial.printf("Picture: %u x %u, %u bytes (JPEG)\\n", (unsigned)fb->width, (unsigned)fb->height, (unsigned)fb->len);
    esp_camera_fb_return(fb);
  }
}

void loop() {
  delay(1000);
}
`

/** The sketch a new board of this part starts with. */
export function defaultSketchFor(partId: string): string {
  if (partId === 'esp32_cam') return DEFAULT_ESP32_CAM_SKETCH
  return getArduinoBoardSpec(partId)?.mcu === 'esp8266-hal'
    ? DEFAULT_ESP8266_BLINK_SKETCH
    : DEFAULT_BLINK_SKETCH
}

/** Deterministic FNV-1a 64-bit hash string for in-memory build caching (browser/Node/Tauri safe). */
export function hashSketchSource(fqbn: string, source: string): string {
  const input = `${fqbn}\0${source}`
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ ((ch + i) & 0xff), 0x01000193) >>> 0
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

/**
 * Parse GCC / avr-gcc / clang (ESP32 HAL builds) stderr lines into structured Monaco
 * diagnostics. Clang's `note:` lines and source excerpts are skipped.
 */
export function parseCompilerDiagnostics(
  stderr: string,
  defaultFile = 'sketch.ino',
): CompileDiagnostic[] {
  const results: CompileDiagnostic[] = []
  const re = /^(?:.+[/\\])?([^:/\\]+):(\d+)(?::(\d+))?:\s*(fatal error|error|warning):\s*(.+)$/

  for (const rawLine of stderr.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const match = re.exec(line)
    if (!match) continue
    const file = match[1] || defaultFile
    const lineNum = Math.max(1, Number.parseInt(match[2]!, 10) || 1)
    const colNum = match[3] ? Math.max(1, Number.parseInt(match[3], 10) || 1) : 1
    const rawSeverity = match[4]!
    const message = match[5]!.trim()
    results.push({
      file,
      line: lineNum,
      column: colNum,
      severity: rawSeverity === 'warning' ? 'warning' : 'error',
      message,
    })
  }
  return results
}

/** Format compiled binary size concisely ("924 B" or "4.2 KB"). */
export function formatBinarySize(bytes: number | null | undefined): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes < 1024) return `${Math.round(bytes)} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

/** Format compile duration concisely ("0.8 s", "2.1 s", "cached"). */
export function formatCompileSummary(result: CompileSketchResult): string {
  if (!result.success) {
    const errorCount = result.diagnostics.filter((d) => d.severity === 'error').length || 1
    return `${errorCount} ${errorCount === 1 ? 'error' : 'errors'}`
  }
  const size = formatBinarySize(result.sizeBytes)
  const timePart = result.cached
    ? 'Compiled (cached)'
    : `Compiled in ${(result.durationMs / 1000).toFixed(1)} s`
  return size ? `${timePart} · ${size}` : timePart
}

const MAX_AVR_FLASH_BYTES = 256 * 1024

/** Validate a user-uploaded `.hex` file and return its decoded byte size. */
export function validateUploadedHex(
  hexText: string,
): { ok: true; sizeBytes: number } | { ok: false; error: string } {
  try {
    const sizeBytes = parseIntelHexInto(hexText, new Uint8Array(MAX_AVR_FLASH_BYTES))
    if (sizeBytes === 0) {
      return { ok: false, error: 'HEX file contains no program data.' }
    }
    return { ok: true, sizeBytes }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Invalid Intel HEX file.',
    }
  }
}

export interface SketchCompileCache {
  get(key: string): CompileSketchResult | undefined
  set(key: string, result: CompileSketchResult): void
  clear(): void
}

export function createSketchCompileCache(): SketchCompileCache {
  const map = new Map<string, CompileSketchResult>()
  return {
    get: (key) => map.get(key),
    set: (key, result) => {
      map.set(key, result)
    },
    clear: () => {
      map.clear()
    },
  }
}

/**
 * Compile an Arduino sketch via the Platform layer with source-hash caching.
 * In `mock` mode (plain `dev:web` browser or Vitest without desktop sidecar), maps valid sketches
 * to our real prebuilt ATmega328P Blink or Serial-Hello Intel HEX fixtures so end-to-end simulation
 * still works in `dev:web`.
 */
export async function compileArduinoSketch(options: {
  platform: Platform
  fqbn: string
  source: string
  sketchName?: string
  cache?: SketchCompileCache
}): Promise<CompileSketchResult> {
  const hashKey = hashSketchSource(options.fqbn, options.source)
  const cached = options.cache?.get(hashKey)
  if (cached && cached.success && cached.hex) {
    return { ...cached, cached: true, durationMs: 0 }
  }

  let result = await options.platform.compileSketch({
    fqbn: options.fqbn,
    source: options.source,
    sketchName: options.sketchName ?? 'sketch.ino',
  })

  // If the backend returned raw stderr without parsed diagnostics, parse on the client as fallback
  if (!result.success && result.diagnostics.length === 0 && result.stderr) {
    const parsed = parseCompilerDiagnostics(result.stderr, options.sketchName ?? 'sketch.ino')
    if (parsed.length > 0) {
      result = { ...result, diagnostics: parsed }
    }
  }

  if (result.success && !result.hex && result.uf2Base64) {
    result = { ...result, hex: UF2_FIRMWARE_PREFIX + result.uf2Base64, uf2Base64: null }
  }

  // ESP32 HAL builds return WebAssembly; it travels in the `hex` slot as `wasm:<base64>`.
  if (result.success && !result.hex && result.wasmBase64) {
    result = { ...result, hex: WASM_FIRMWARE_PREFIX + result.wasmBase64, wasmBase64: null }
  }

  // In mock mode (`dev:web`), supply a real executable AVR fixture HEX so Blink & Serial run!
  if (options.platform.kind === 'mock' && result.success && result.hex === ':00000001FF\n') {
    const usesSerial = /\bSerial\s*\./.test(options.source)
    const fixtureHex = usesSerial ? SERIAL_HELLO_ATMEGA328P_HEX : BLINK_ATMEGA328P_HEX
    const sizeBytes = parseIntelHexInto(fixtureHex, new Uint8Array(MAX_AVR_FLASH_BYTES))
    result = {
      ...result,
      hex: fixtureHex,
      sizeBytes,
    }
  }

  if (result.success && result.hex) {
    options.cache?.set(hashKey, result)
  }

  return result
}
