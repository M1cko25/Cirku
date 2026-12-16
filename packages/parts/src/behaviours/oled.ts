import type { PartBehaviourModule, PartBehaviourOutputs, PinElectricalState } from '../sdk'

function isPowered(
  vcc: PinElectricalState | undefined,
  gnd: PinElectricalState | undefined,
): boolean {
  const vccOk = vcc ? (vcc.voltage !== null ? vcc.voltage >= 2.5 : vcc.digital === true) : false
  const gndOk = gnd ? gnd.level === 'low' || gnd.digital === false : false
  return vccOk && gndOk
}

/** Parse an I2C address property (`'0x3C'` or `60`) into a 7-bit integer. */
export function parseI2cAddress(raw: unknown, fallback = 0x3c): number {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 0x7f) {
    return raw
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    const parsed = trimmed.startsWith('0x') || trimmed.startsWith('0X')
      ? Number.parseInt(trimmed.slice(2), 16)
      : Number.parseInt(trimmed, 10)
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 0x7f) {
      return parsed
    }
  }
  return fallback
}

/** Read one pixel `(x, y)` from an SSD1306 page-layout 1-bit framebuffer (`128 x 64`). */
export function getOledPixel(
  framebuffer: Uint8Array,
  x: number,
  y: number,
  width = 128,
): boolean {
  if (x < 0 || x >= width || y < 0) return false
  const page = y >> 3
  const bit = y & 7
  const idx = page * width + x
  if (idx < 0 || idx >= framebuffer.length) return false
  return ((framebuffer[idx]! >> bit) & 1) !== 0
}

/** Count total lit pixels in an SSD1306 1-bit framebuffer. */
export function countLitOledPixels(framebuffer: Uint8Array): number {
  let count = 0
  for (let i = 0; i < framebuffer.length; i++) {
    let b = framebuffer[i]!
    while (b !== 0) {
      b &= b - 1
      count++
    }
  }
  return count
}

/** Number of trailing parameter bytes expected after an SSD1306 command opcode. */
function commandArgCount(cmd: number): number {
  switch (cmd) {
    // 1-argument commands
    case 0x20: // Set Memory Addressing Mode
    case 0x81: // Set Contrast Control
    case 0x8d: // Charge Pump Setting
    case 0xa8: // Set Multiplex Ratio
    case 0xd3: // Set Display Offset
    case 0xd5: // Set Display Clock Divide Ratio
    case 0xd9: // Set Pre-charge Period
    case 0xda: // Set COM Pins Hardware Config
    case 0xdb: // Set VCOMH Deselect Level
      return 1
    // 2-argument commands
    case 0x21: // Set Column Address (start, end)
    case 0x22: // Set Page Address (start, end)
    case 0xa3: // Set Vertical Scroll Area
      return 2
    // 5-argument scroll commands
    case 0x29:
    case 0x2a:
      return 5
    // 6-argument scroll commands
    case 0x26:
    case 0x27:
      return 6
    default:
      return 0
  }
}

/**
 * Deterministic SSD1306 128x64 I2C OLED controller behaviour (Part SDK v1).
 * Implements the SSD1306 I2C control-byte protocol (`0x00`/`0x40`/`0x80`/`0xC0`), horizontal,
 * vertical, and page GDDRAM addressing modes, display on/off, and inversion so the real
 * Arduino Adafruit SSD1306 library renders directly into the 1024-byte framebuffer.
 */
export const oledSsd1306Behaviour: PartBehaviourModule = {
  partIds: ['oled_096_i2c'],
  fidelity: 'behavioural',
  create(ctx) {
    const width = typeof ctx.properties.width === 'number' ? ctx.properties.width : 128
    const height = typeof ctx.properties.height === 'number' ? ctx.properties.height : 64
    const pages = Math.max(1, Math.ceil(height / 8))
    const i2cAddress = parseI2cAddress(ctx.properties.i2c_address, 0x3c)

    const gddram = new Uint8Array(width * pages)
    let displayOn = false
    let inverted = false
    let entireDisplayOn = false
    let addressingMode: 0 | 1 | 2 = 2 // SSD1306 power-on default: Page Addressing Mode
    let colStart = 0
    let colEnd = width - 1
    let pageStart = 0
    let pageEnd = pages - 1
    let curCol = 0
    let curPage = 0

    let pendingCmd: number | null = null
    let pendingArgs: number[] = []
    let pendingArgTarget = 0

    const applyCommand = (cmd: number, args: readonly number[]) => {
      if (cmd === 0xae) {
        displayOn = false
      } else if (cmd === 0xaf) {
        displayOn = true
      } else if (cmd === 0xa6) {
        inverted = false
      } else if (cmd === 0xa7) {
        inverted = true
      } else if (cmd === 0xa4) {
        entireDisplayOn = false
      } else if (cmd === 0xa5) {
        entireDisplayOn = true
      } else if (cmd === 0x20) {
        const m = (args[0] ?? 2) & 0x03
        addressingMode = m === 0 ? 0 : m === 1 ? 1 : 2
      } else if (cmd === 0x21) {
        colStart = Math.min(width - 1, (args[0] ?? 0) & 0x7f)
        colEnd = Math.min(width - 1, (args[1] ?? width - 1) & 0x7f)
        if (colEnd < colStart) colEnd = colStart
        curCol = colStart
      } else if (cmd === 0x22) {
        pageStart = Math.min(pages - 1, (args[0] ?? 0) & 0x07)
        pageEnd = Math.min(pages - 1, (args[1] ?? pages - 1) & 0x07)
        if (pageEnd < pageStart) pageEnd = pageStart
        curPage = pageStart
      } else if (cmd >= 0x00 && cmd <= 0x0f) {
        curCol = (curCol & 0xf0) | (cmd & 0x0f)
        if (curCol >= width) curCol = width - 1
      } else if (cmd >= 0x10 && cmd <= 0x1f) {
        curCol = (curCol & 0x0f) | ((cmd & 0x0f) << 4)
        if (curCol >= width) curCol = width - 1
      } else if (cmd >= 0xb0 && cmd <= 0xb7) {
        curPage = Math.min(pages - 1, cmd & 0x07)
      }
    }

    const pushCommandByte = (byte: number) => {
      if (pendingCmd !== null) {
        pendingArgs.push(byte)
        if (pendingArgs.length >= pendingArgTarget) {
          const cmd = pendingCmd
          const args = pendingArgs
          pendingCmd = null
          pendingArgs = []
          pendingArgTarget = 0
          applyCommand(cmd, args)
        }
        return
      }
      const needed = commandArgCount(byte)
      if (needed === 0) {
        applyCommand(byte, [])
      } else {
        pendingCmd = byte
        pendingArgs = []
        pendingArgTarget = needed
      }
    }

    const pushDataByte = (byte: number) => {
      const idx = curPage * width + curCol
      if (idx >= 0 && idx < gddram.length) {
        gddram[idx] = byte & 0xff
      }
      if (addressingMode === 0) {
        // Horizontal addressing mode
        curCol++
        if (curCol > colEnd) {
          curCol = colStart
          curPage++
          if (curPage > pageEnd) {
            curPage = pageStart
          }
        }
      } else if (addressingMode === 1) {
        // Vertical addressing mode
        curPage++
        if (curPage > pageEnd) {
          curPage = pageStart
          curCol++
          if (curCol > colEnd) {
            curCol = colStart
          }
        }
      } else {
        // Page addressing mode
        curCol++
        if (curCol >= width) curCol = 0
      }
    }

    const processI2cWrite = (data: Uint8Array) => {
      let i = 0
      while (i < data.length) {
        const control = data[i++]!
        const continuation = (control & 0x80) !== 0
        const isData = (control & 0x40) !== 0
        if (continuation) {
          if (i >= data.length) break
          const payload = data[i++]!
          if (isData) pushDataByte(payload)
          else pushCommandByte(payload)
        } else {
          // Rest of transaction is pure stream of commands or GDDRAM data
          while (i < data.length) {
            const payload = data[i++]!
            if (isData) pushDataByte(payload)
            else pushCommandByte(payload)
          }
        }
      }
    }

    const resetState = () => {
      gddram.fill(0)
      displayOn = false
      inverted = false
      entireDisplayOn = false
      addressingMode = 2
      colStart = 0
      colEnd = width - 1
      pageStart = 0
      pageEnd = pages - 1
      curCol = 0
      curPage = 0
      pendingCmd = null
      pendingArgs = []
      pendingArgTarget = 0
    }

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
        if (!powered) {
          return {
            visual: {
              kind: 'oled',
              width,
              height,
              framebuffer: new Uint8Array(gddram.length),
              displayOn: false,
              inverted: false,
            },
          }
        }

        for (const tx of inputs.i2cTransactions ?? []) {
          if (tx.address !== i2cAddress || tx.direction !== 'write') continue
          processI2cWrite(tx.data)
        }

        const outBuffer = entireDisplayOn
          ? new Uint8Array(gddram.length).fill(0xff)
          : new Uint8Array(gddram)

        return {
          visual: {
            kind: 'oled',
            width,
            height,
            framebuffer: outBuffer,
            displayOn,
            inverted,
          },
        }
      },
      reset() {
        resetState()
      },
    }
  },
}
