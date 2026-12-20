import type { HwPort, HwUploadErrorKind, HwUploadResult } from './hardwareService'

/** FQBN the Cirku ESP32 HAL maps to for the real build (backend contract, section H). */
export const REAL_ESP32_FQBN = 'esp32:esp32:esp32'

/** Real-hardware FQBN per board part, or null when the board can't be flashed over USB in v1. */
const REAL_FQBN: Readonly<Record<string, string>> = {
  'arduino:avr:uno': 'arduino:avr:uno',
  'arduino:avr:nano': 'arduino:avr:nano',
  'arduino:avr:mega': 'arduino:avr:mega',
  'arduino:avr:pro': 'arduino:avr:pro',
  'rp2040:rp2040:rpipico': 'rp2040:rp2040:rpipico',
  'cirku:esp32hal:devkit': REAL_ESP32_FQBN,
}

/** Simulator FQBN to the FQBN of the real build; null for ESP8266 and anything else. */
export function realFqbnFor(simFqbn: string): string | null {
  return REAL_FQBN[simFqbn] ?? null
}

/** Pico W flashes with its own variant. */
export function realFqbnForPart(partId: string, simFqbn: string): string | null {
  if (partId === 'pico_w') return 'rp2040:rp2040:rpipicow'
  return realFqbnFor(simFqbn)
}

function boardKey(fqbn: string): string {
  const [vendor, arch, board] = fqbn.split(':')
  // AVR boards share a core, so the board id matters; other cores are matched by core.
  return vendor === 'arduino' && arch === 'avr' ? `${vendor}:${arch}:${board}` : `${vendor}:${arch}`
}

/** True when a detected board type is a different board than the one chosen. */
export function portMismatch(port: HwPort, chosenFqbn: string): boolean {
  if (!port.detectedFqbn) return false
  return boardKey(port.detectedFqbn) !== boardKey(chosenFqbn)
}

export function portDisplay(port: HwPort): string {
  const detected = port.detectedName ? `${port.detectedName} (detected)` : port.label
  return detected ? `${port.address} · ${detected}` : port.address
}

/** Only serial ports can be flashed or read. */
export function isSerialPort(port: HwPort): boolean {
  return port.protocol === 'serial'
}

/** First `Serial.begin(N)` in the sketch, else null. */
export function parseSerialBaud(source: string): number | null {
  const m = /\bSerial\s*\.\s*begin\s*\(\s*(\d{3,7})\b/.exec(source)
  return m ? Number(m[1]) : null
}

export const LINUX_DIALOUT_COMMAND = 'sudo usermod -a -G dialout $USER'

export interface UploadErrorText {
  title: string
  /** Offer "Copy command" with this text. */
  copy?: string
}

/** Plain-language error for an upload result (design note section B). */
export function describeUploadError(result: HwUploadResult, port: string): UploadErrorText {
  const kind: HwUploadErrorKind = result.errorKind ?? 'other'
  switch (kind) {
    case 'busy':
      return {
        title: `${port} is in use by another app (Arduino IDE, a serial monitor?). Close it and try again.`,
      }
    case 'permission':
      return {
        title: `Cirku can't open ${port}. Add yourself to the \`dialout\` group, then log out and in.`,
        copy: LINUX_DIALOUT_COMMAND,
      }
    case 'no_answer':
      return {
        title:
          "The board didn't answer. Check the board type and port. For ESP32, hold BOOT while the upload starts.",
      }
    case 'compile':
      return { title: 'This sketch builds in the simulator but not for the real board.' }
    case 'core_missing':
      return { title: `The ${result.message ?? 'board'} compiler is not installed yet.` }
    case 'no_port':
      return { title: 'No board found on that port. Plug it in with a USB cable and try again.' }
    default:
      return { title: result.message || 'The upload failed.' }
  }
}

/** Esp32 gets its own wording for compile errors. */
export function compileErrorTitle(boardName: string, fqbn: string): string {
  return fqbn === REAL_ESP32_FQBN
    ? 'This sketch builds in the simulator but not for the real ESP32.'
    : `${boardName}'s sketch doesn't build for the real board.`
}

export function formatDisconnected(port: string): string {
  return `${port} disconnected`
}
