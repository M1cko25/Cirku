import { readFileSync } from 'node:fs'
import { Simulator, type RP2040 } from 'rp2040js'
import { describe, expect, it } from 'vitest'
import { CIRKU_RP2040_BOOTROM, CIRKU_RP2040_BOOTROM_BYTES } from './bootrom.generated'
import { loadUf2Into } from './uf2'

/*
 * Headless checks of the Cirku RP2040 boot ROM (tools/rp2040-bootrom) with real arduino-pico
 * 3.9.5 firmware (fixtures/rp2040/*.ino, compiled to the .uf2 files next to them). The MCU
 * boots through the ROM's own reset vector: ROM -> boot2 -> sketch.
 */

const ROM_WORDS = 16384 // 64 KB: the most a 16-bit ROM table pointer can address

interface Run {
  text: string
  mcu: RP2040
  ledToggles: number
}

function runFirmware(fixture: string, maxMs: number, stopAt?: string): Run {
  const sim = new Simulator()
  const { rp2040: mcu, clock } = sim
  mcu.logger = { debug() {}, info() {}, warn() {}, error() {} }
  // rp2040js serves any address below bootrom.length * 4 from this array.
  Object.defineProperty(mcu, 'bootrom', { value: new Uint32Array(ROM_WORDS) })
  mcu.bootrom.set(CIRKU_RP2040_BOOTROM)
  mcu.reset() // also erases flash, so load the image afterwards
  loadUf2Into(readFileSync(new URL(`../fixtures/rp2040/${fixture}`, import.meta.url)), mcu.flash)

  let text = ''
  const uart0 = mcu.uart[0]
  const led = mcu.gpio[25]
  if (!uart0 || !led) throw new Error('rp2040js layout changed')
  uart0.onByte = (b: number) => {
    text += String.fromCharCode(b)
  }
  let ledState = led.outputValue
  let ledToggles = 0
  const end = maxMs * 1e6
  const core = mcu.core
  let steps = 0
  while (clock.nanos < end) {
    if (core.waiting) {
      const next = clock.nanosToNextAlarm
      clock.tick(next > 0 ? Math.min(next, end - clock.nanos) : 1000)
    } else {
      clock.tick(core.executeInstruction() * 8)
    }
    if ((++steps & 0x3ff) === 0) {
      if (led.outputValue !== ledState) {
        ledState = led.outputValue
        ledToggles++
      }
      if (stopAt && text.includes(stopAt)) break
    }
  }
  return { text, mcu, ledToggles }
}

function parseLines(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const line of text.split(/\r?\n/)) {
    const eq = line.indexOf('=')
    if (eq > 0) out.set(line.slice(0, eq), line.slice(eq + 1))
  }
  return out
}

const bits = new DataView(new ArrayBuffer(8))
const fround = Math.fround
const fhex = (x: number): string => {
  bits.setFloat32(0, x)
  return bits.getUint32(0).toString(16).padStart(8, '0')
}
const dhex = (x: number): string => {
  bits.setFloat64(0, x)
  return bits.getBigUint64(0).toString(16).padStart(16, '0')
}
const fromF = (hex: string): number => {
  bits.setUint32(0, parseInt(hex, 16))
  return bits.getFloat32(0)
}
const fromD = (hex: string): number => {
  bits.setBigUint64(0, BigInt(`0x${hex}`))
  return bits.getFloat64(0)
}

describe('Cirku RP2040 boot ROM image', () => {
  it('has the ROM header pico-sdk reads and fits in 64 KB', () => {
    expect(CIRKU_RP2040_BOOTROM.length * 4).toBe(CIRKU_RP2040_BOOTROM_BYTES)
    expect(CIRKU_RP2040_BOOTROM_BYTES).toBeLessThanOrEqual(ROM_WORDS * 4)
    // 'M', 'u', 0x01, version 2 (RP2040-B1)
    expect(CIRKU_RP2040_BOOTROM[4]).toBe(0x0201754d)
    // the reset vector is a Thumb address inside the image
    expect((CIRKU_RP2040_BOOTROM[1] ?? 0) & 1).toBe(1)
    expect(CIRKU_RP2040_BOOTROM[1]).toBeLessThan(CIRKU_RP2040_BOOTROM_BYTES)
  })
})

describe('Cirku RP2040 boot ROM with arduino-pico firmware', () => {
  it('boots a Blink sketch: prints over Serial1 and toggles GP25', () => {
    const { text, ledToggles } = runFirmware('rom-blink.uf2', 150)
    expect(text).toContain('rom-blink boot')
    expect(text).toContain('tick 0')
    expect(text).toContain('tick 3')
    expect(ledToggles).toBeGreaterThanOrEqual(3)
  })

  it('programs flash through flash_range_erase / flash_range_program (EEPROM.commit)', () => {
    const { text, mcu } = runFirmware('rom-flash.uf2', 400, 'END')
    const v = parseLines(text)
    expect(v.get('commit')).toBe('1')
    // 16 programmed bytes, then erased (0xff) bytes from the same sector
    expect(v.get('data')).toBe('a0a1a2a3a4a5a6a7a8a9aaabacadaeafffff')
    const offset = parseInt(v.get('offset') ?? 'x', 16)
    expect(Array.from(mcu.flash.subarray(offset, offset + 3))).toEqual([0xa0, 0xa1, 0xa2])
  })

  describe('float and double support', () => {
    const run = runFirmware('rom-float.uf2', 400, 'END')
    const v = parseLines(run.text)

    const fa = fround(1.1)
    const fb = -2.75
    const fc = 3
    const fang = fround(0.7)
    const [da, db, dc, dang] = [1.1, -2.75, 3, 0.7]

    it('finishes the sketch', () => {
      expect(run.text).toContain('rom-float begin')
      expect(run.text).toContain('END')
    })

    it('does correctly rounded float arithmetic', () => {
      expect(v.get('fadd')).toBe(fhex(fround(fa + fb)))
      expect(v.get('fsub')).toBe(fhex(fround(fa - fb)))
      expect(v.get('fmul')).toBe(fhex(fround(fa * fb)))
      expect(v.get('fdiv')).toBe(fhex(fround(fa / fb)))
      expect(v.get('fsqrt')).toBe(fhex(fround(Math.sqrt(fc))))
    })

    it('does correctly rounded double arithmetic', () => {
      expect(v.get('dadd')).toBe(dhex(da + db))
      expect(v.get('dsub')).toBe(dhex(da - db))
      expect(v.get('dmul')).toBe(dhex(da * db))
      expect(v.get('ddiv')).toBe(dhex(da / db))
      expect(v.get('dsqrt')).toBe(dhex(Math.sqrt(dc)))
    })

    it('matches the RP2040 ROM on special values (no NaN results, flush to zero)', () => {
      // The RP2040 ROM treats NaN as infinity and never returns NaN from these operations.
      expect(v.get('fsqrtneg')).toBe('ff800000')
      expect(v.get('fdivzero')).toBe('7f800000')
      expect(v.get('fzerozero')).toBe('7f800000')
      expect(v.get('fnanadd')).toBe('7f800000')
      expect(v.get('finfsub')).toBe('7f800000')
      expect(v.get('fsmallmul')).toBe('00000000') // 1e-60 underflows to zero (no denormals)
      expect(v.get('dsqrtneg')).toBe('fff0000000000000')
      expect(v.get('ddivzero')).toBe('7ff0000000000000')
      expect(v.get('dzerozero')).toBe('7ff0000000000000')
    })

    it('compares floats and doubles, including NaN', () => {
      const expected: Record<string, string> = {
        flt: '0',
        fgt: '1',
        fle: '1',
        fge: '0',
        feq: '1',
        fne: '1',
        fnanlt: '0',
        fnangt: '0',
        fnaneq: '0',
        fnanne: '1',
        fisnan: '1',
        fisinf: '1',
        dlt: '0',
        dgt: '1',
        dle: '1',
        dge: '0',
        deq: '1',
        dnanlt: '0',
        dnangt: '0',
        dnaneq: '0',
        dnanne: '1',
      }
      for (const [k, want] of Object.entries(expected)) expect(v.get(k), k).toBe(want)
    })

    it('converts to integers with truncation and saturation', () => {
      const expected: Record<string, string> = {
        f2i: '-2',
        f2ineg: '-1',
        f2ibig: '2147483647',
        f2inbig: '-2147483648',
        f2u: '3000000000',
        f2uneg: '0',
        f2uhuge: '4294967295',
        f2l: '-3000000000',
        f2lneg: '-2',
        f2lhuge: '9223372036854775807',
        f2lnhuge: '-9223372036854775808',
        f2ul: '18446744073709551615',
        f2ulneg: '0',
        d2i: '-2',
        d2ibig: '2147483647',
        d2inbig: '-2147483648',
        d2u: '3000000000',
        d2uneg: '0',
        d2ularge: '4294967295',
        d2l: '-3000000000',
        d2lneg: '-2',
        d2lhuge: '9223372036854775807',
        d2lnhuge: '-9223372036854775808',
        d2ul: '5000000000',
        d2ulneg: '0',
      }
      for (const [k, want] of Object.entries(expected)) expect(v.get(k), k).toBe(want)
    })

    it('converts from integers with round-to-nearest', () => {
      expect(v.get('i2f')).toBe(fhex(fround(-123456789)))
      expect(v.get('u2f')).toBe(fhex(fround(0xffffffff)))
      expect(v.get('l2f')).toBe(fhex(fround(Number(-1234567890123456789n))))
      expect(v.get('ul2f')).toBe(fhex(fround(Number(0xfedcba9876543210n))))
      expect(v.get('i2d')).toBe(dhex(-123456789))
      expect(v.get('u2d')).toBe(dhex(0xffffffff))
      expect(v.get('l2d')).toBe(dhex(Number(-1234567890123456789n)))
      expect(v.get('ul2d')).toBe(dhex(Number(0xfedcba9876543210n)))
      expect(v.get('f2d')).toBe(dhex(fa))
      expect(v.get('d2f')).toBe(fhex(fround(da)))
    })

    it('computes float sqrt/sin/cos/tan/exp/log/atan2 and sincos', () => {
      const cases: [string, number][] = [
        ['fsin', Math.sin(fang)],
        ['fcos', Math.cos(fang)],
        ['ftan', Math.tan(fang)],
        ['fexp', Math.exp(fang)],
        ['flog', Math.log(fc)],
        ['fatan2', Math.atan2(fa, fb)],
        ['fsincos_s', Math.sin(fang)],
        ['fsincos_c', Math.cos(fang)],
      ]
      for (const [k, want] of cases) {
        const got = fromF(v.get(k) ?? 'nan')
        expect(Math.abs(got - want), k).toBeLessThanOrEqual(Math.abs(want) * 1e-6)
      }
      // |x| >= 128: pico-sdk first reduces x with remainderf(x, (float)(2 * pi)), so only an
      // absolute error bound holds (the Raspberry Pi ROM gives the same result to 1 ulp).
      const big = fromF(v.get('fsinbig') ?? 'nan')
      expect(Math.abs(big - Math.sin(fround(fang + 1000)))).toBeLessThan(1e-5)
    })

    it('computes double sqrt/sin/cos/tan/exp/log/atan2 and sincos', () => {
      const cases: [string, number][] = [
        ['dsin', Math.sin(dang)],
        ['dcos', Math.cos(dang)],
        ['dtan', Math.tan(dang)],
        ['dexp', Math.exp(dang)],
        ['dlog', Math.log(dc)],
        ['datan2', Math.atan2(da, db)],
        // sincos() goes through pico-sdk's ROM v2 shim and the pinned ROM entry points
        ['dsincos_s', Math.sin(dang)],
        ['dsincos_c', Math.cos(dang)],
      ]
      for (const [k, want] of cases) {
        const got = fromD(v.get(k) ?? '7ff8000000000000')
        expect(Math.abs(got - want), k).toBeLessThanOrEqual(Math.abs(want) * 1e-14)
      }
      // |x| >= 1024: pico-sdk reduces x with remainder(x, 2 * pi rounded) first.
      const big = fromD(v.get('dsinbig') ?? '7ff8000000000000')
      expect(Math.abs(big - Math.sin(dang + 5000))).toBeLessThan(1e-12)
    })

    it('formats floats with printf and String()', () => {
      expect(v.get('printf_f')).toBe(fa.toFixed(6))
      expect(v.get('printf_neg')).toBe(fb.toFixed(3))
      expect(v.get('printf_d')).toBe((da * 1000).toFixed(6))
      expect(v.get('printf_e')).toBe('1.000000e+20')
      expect(v.get('string_f')).toBe(fb.toFixed(2))
      expect(v.get('string_f4')).toBe(fround(fa * fc).toFixed(4))
      expect(v.get('string_d')).toBe((db * 1000).toFixed(3))
      expect(v.get('print_f')).toBe(fang.toFixed(5))
    })
  })
})
