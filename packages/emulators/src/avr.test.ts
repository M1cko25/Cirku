import { readFileSync } from 'node:fs'
import * as Comlink from 'comlink'
import { describe, expect, it } from 'vitest'
import {
  SimScheduler,
  type PinChangeEvent,
  type PwmChangeEvent,
  type SimEvent,
} from '@cirku/sim-core'
import {
  AvrEmulator,
  BLINK_ATMEGA328P_HEX,
  IntelHexError,
  SERIAL_HELLO_ATMEGA328P_HEX,
  createAvrSimDevice,
  createAvrWorkerSimDevice,
  createAvrWorkerTarget,
  encodeIntelHex,
  parseIntelHex,
  wrapAvrWorker,
} from './index'

function wordsToHex(words: number[]): string {
  const bytes = new Uint8Array(words.length * 2)
  words.forEach((w, i) => {
    bytes[i * 2] = w & 0xff
    bytes[i * 2 + 1] = (w >> 8) & 0xff
  })
  return encodeIntelHex(bytes)
}

describe('Intel HEX parser & encoder', () => {
  it('round-trips bytes including addresses above 64 KiB (extended linear address)', () => {
    const sample = new Uint8Array([0x01, 0x23, 0x45, 0x67, 0x89, 0xab, 0xcd, 0xef])
    const hex = encodeIntelHex(sample, 0x10010)
    expect(hex).toContain(':020000040001F9')
    const decoded = parseIntelHex(hex, 0x20000)
    expect(Array.from(decoded.slice(0x10010, 0x10018))).toEqual(Array.from(sample))
  })

  it('rejects bad checksums, missing EOF, and out-of-bounds addresses', () => {
    expect(() => parseIntelHex(':01000000AA00\n:00000001FF', 256)).toThrow(IntelHexError)
    expect(() => parseIntelHex(':01000000AA55', 256)).toThrow(IntelHexError)
    expect(() => parseIntelHex(':0200FF00AABB98\n:00000001FF', 256)).toThrow(IntelHexError)
  })
})

describe('AvrEmulator (ATmega328P)', () => {
  it('matches committed .hex fixture files on disk', () => {
    const blinkDisk = readFileSync(
      new URL('./fixtures/blink-atmega328p.hex', import.meta.url),
      'utf8',
    ).trim()
    const helloDisk = readFileSync(
      new URL('./fixtures/serial-hello-atmega328p.hex', import.meta.url),
      'utf8',
    ).trim()
    expect(blinkDisk).toBe(BLINK_ATMEGA328P_HEX)
    expect(helloDisk).toBe(SERIAL_HELLO_ATMEGA328P_HEX)
  })

  it('runs the prebuilt Blink fixture and toggles PB5 (D13) at ~1 Hz sim time', () => {
    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
    emu.loadHex(BLINK_ATMEGA328P_HEX)

    const pinEvents: PinChangeEvent[] = []
    // Run 2.1 seconds in 10 ms slices
    for (let i = 0; i < 210; i++) {
      for (const ev of emu.runSlice(10_000_000n)) {
        if (ev.type === 'pin:change' && ev.pinId === 'D13') {
          pinEvents.push(ev)
        }
      }
    }

    // Initial DDRB=0x20 -> output_low, then immediate toggle -> output_high,
    // followed by toggles at ~500 ms, ~1000 ms, ~1500 ms, ~2000 ms.
    const highEvents = pinEvents.filter((e) => e.mode === 'output_high')
    const lowAfterFirstHigh = pinEvents.filter(
      (e) => e.mode === 'output_low' && e.timeNs > (highEvents[0]?.timeNs ?? 0n),
    )

    expect(highEvents.length).toBeGreaterThanOrEqual(3)
    expect(lowAfterFirstHigh.length).toBeGreaterThanOrEqual(2)

    const periodNs = highEvents[1]!.timeNs - highEvents[0]!.timeNs
    const periodMs = Number(periodNs) / 1_000_000
    expect(periodMs).toBeGreaterThan(990)
    expect(periodMs).toBeLessThan(1010)

    const halfPeriodNs = lowAfterFirstHigh[0]!.timeNs - highEvents[0]!.timeNs
    const halfPeriodMs = Number(halfPeriodNs) / 1_000_000
    expect(halfPeriodMs).toBeGreaterThan(495)
    expect(halfPeriodMs).toBeLessThan(505)
  })

  it('runs the prebuilt Serial "hello" fixture and emits "hello\\n" over UART TX', () => {
    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-1' })
    emu.loadHex(SERIAL_HELLO_ATMEGA328P_HEX)

    const txBytes: number[] = []
    // 6 bytes at 9600 baud 8N1 take ~6.25 ms; run 20 ms in 1 ms slices
    for (let i = 0; i < 20; i++) {
      for (const ev of emu.runSlice(1_000_000n)) {
        if (ev.type === 'uart:tx' && ev.port === 0) {
          txBytes.push(ev.byte)
        }
      }
    }

    expect(String.fromCharCode(...txBytes)).toBe('hello\n')
  })

  it('receives UART RX bytes and echoes them back on TX', () => {
    // Small AVR echo program (9600 baud 8N1 on USART0):
    //   Init UBRR0=103, UCSR0C=0x06, UCSR0B=0x18
    //   loop: wait RXC0 (bit 7 of UCSR0A), read UDR0, wait UDRE0 (bit 5), write UDR0, RJMP loop
    const echoHex = wordsToHex([
      0xe000, // LDI R16, 0
      0x9300,
      0x00c5, // STS UBRR0H, R16
      0xe607, // LDI R16, 103
      0x9300,
      0x00c4, // STS UBRR0L, R16
      0xe006, // LDI R16, 0x06
      0x9300,
      0x00c2, // STS UCSR0C, R16
      0xe108, // LDI R16, 0x18 (RXEN|TXEN)
      0x9300,
      0x00c1, // STS UCSR0B, R16
      // wait_rx (word 12):
      0x9110,
      0x00c0, // LDS R17, UCSR0A
      0xff17, // SBRS R17, 7 (RXC0)
      0xcffc, // RJMP wait_rx (-4)
      0x9100,
      0x00c6, // LDS R16, UDR0
      // wait_tx (word 18):
      0x9110,
      0x00c0, // LDS R17, UCSR0A
      0xff15, // SBRS R17, 5 (UDRE0)
      0xcffc, // RJMP wait_tx (-4)
      0x9300,
      0x00c6, // STS UDR0, R16
      0xcff3, // RJMP wait_rx (-13)
    ])

    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-echo' })
    emu.loadHex(echoHex)

    const rxEvents: number[] = []
    const txEvents: number[] = []
    for (const ch of 'OK') {
      emu.sendUart(ch.charCodeAt(0))
    }

    for (let i = 0; i < 15; i++) {
      for (const ev of emu.runSlice(1_000_000n)) {
        if (ev.type === 'uart:rx') rxEvents.push(ev.byte)
        if (ev.type === 'uart:tx') txEvents.push(ev.byte)
      }
    }

    expect(String.fromCharCode(...rxEvents)).toBe('OK')
    expect(String.fromCharCode(...txEvents)).toBe('OK')
  })

  it('reads external GPIO input via setPin and mirrors it to an output pin', () => {
    // Configure D13 (PB5) output, D2 (PD2) input; loop: copy PIND bit 2 -> PORTB bit 5
    const mirrorHex = wordsToHex([
      0xe200, // LDI R16, 0x20
      0xb904, // OUT DDRB, R16
      // loop (word 2):
      0xb119, // IN R17, PIND (0x09)
      0xfd12, // SBRC R17, 2 (skip if PD2 == 0)
      0xc002, // RJMP set_high (+2 -> word 7)
      0xe020, // LDI R18, 0x00
      0xc001, // RJMP write_out (+1 -> word 8)
      // set_high (word 7):
      0xe220, // LDI R18, 0x20
      // write_out (word 8):
      0xb925, // OUT PORTB, R18
      0xcff8, // RJMP loop (-8 -> word 2)
    ])

    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-io' })
    emu.loadHex(mirrorHex)

    emu.setPin('D2', false)
    emu.runSlice(1_000_000n)
    expect(emu.getPinState('D13')).toBe('output_low')

    emu.setPin('D2', true)
    const events = emu.runSlice(1_000_000n)
    expect(emu.getPinState('PB5')).toBe('output_high')
    expect(
      events.some((e) => e.type === 'pin:change' && e.pinId === 'D13' && e.level === true),
    ).toBe(true)
  })

  it('samples analog input via setAdc and emits an adc:read event', () => {
    // Configure ADMUX = 0x40 (AVCC ref, ADC0), ADCSRA = 0xC7 (ADEN|ADSC, prescaler 128), then halt
    const adcHex = wordsToHex([
      0xe400, // LDI R16, 0x40 (AVCC ref, channel 0)
      0x9300,
      0x007c, // STS ADMUX, R16
      0xec07, // LDI R16, 0xC7 (ADEN | ADSC | prescaler 128)
      0x9300,
      0x007a, // STS ADCSRA, R16
      0xcfff, // RJMP .
    ])

    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-adc' })
    emu.loadHex(adcHex)
    emu.setAdc(0, 2.5)

    const events = emu.runSlice(1_000_000n)
    const adcEvents = events.filter((e) => e.type === 'adc:read')
    expect(adcEvents).toHaveLength(1)
    expect(adcEvents[0]).toMatchObject({
      type: 'adc:read',
      deviceId: 'uno-adc',
      channel: 0,
      voltage: 2.5,
      value: 512,
    })
  })

  it('emits pwm:change with duty and carrier frequency for Timer0 Fast PWM on D6 (OC0A)', () => {
    // Configure PD6 (D6) output, OCR0A = 127, TCCR0A = 0x83 (COM0A1 | Fast PWM), TCCR0B = 0x03 (prescaler 64)
    const pwmHex = wordsToHex([
      0xe400, // LDI R16, 0x40 (PD6)
      0xb90a, // OUT DDRD (0x0A), R16
      0xe70f, // LDI R16, 127 (0x7F)
      0xbd07, // OUT OCR0A (0x27), R16
      0xe803, // LDI R16, 0x83 (COM0A1 | WGM01 | WGM00)
      0xbd04, // OUT TCCR0A (0x24), R16
      0xe003, // LDI R16, 0x03 (CS01 | CS00 -> /64)
      0xbd05, // OUT TCCR0B (0x25), R16
      0xcfff, // RJMP .
    ])

    const emu = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-pwm' })
    emu.loadHex(pwmHex)

    const events = emu.runSlice(1_000_000n)
    const pwmEvents = events.filter((e): e is PwmChangeEvent => e.type === 'pwm:change')
    expect(pwmEvents).toHaveLength(1)
    expect(pwmEvents[0]!.pinId).toBe('D6')
    expect(pwmEvents[0]!.duty).toBeCloseTo(0.5, 5)
    expect(pwmEvents[0]!.frequencyHz).toBeCloseTo(16_000_000 / (64 * 256), 5)
  })

  it('is strictly deterministic across repeated runs', () => {
    const runOnce = (): readonly SimEvent[] => {
      const scheduler = new SimScheduler({ seed: 123, sliceNs: 1_000_000n })
      const blink = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-blink' })
      blink.loadHex(BLINK_ATMEGA328P_HEX)
      const serial = new AvrEmulator({ mcu: 'atmega328p', deviceId: 'uno-serial' })
      serial.loadHex(SERIAL_HELLO_ATMEGA328P_HEX)

      scheduler.registerDevice(createAvrSimDevice(blink))
      scheduler.registerDevice(createAvrSimDevice(serial))
      scheduler.runForSync(600_000_000n)
      return [...scheduler.bus.getLog()]
    }

    const logA = runOnce()
    const logB = runOnce()
    expect(logA.length).toBeGreaterThan(6)
    expect(logA).toEqual(logB)
  })
})

describe('AvrEmulator (ATmega2560)', () => {
  it('toggles PB7 (Mega D13) and transmits on USART0', () => {
    // DDRB = 0x80 (PB7), PORTB = 0x80, init USART0 @ 9600, send 'M', halt
    const megaHex = wordsToHex([
      0xe800, // LDI R16, 0x80 (PB7)
      0xb904, // OUT DDRB, R16
      0xb905, // OUT PORTB, R16
      0xe000, // LDI R16, 0
      0x9300,
      0x00c5, // STS UBRR0H, R16
      0xe607, // LDI R16, 103
      0x9300,
      0x00c4, // STS UBRR0L, R16
      0xe006, // LDI R16, 0x06
      0x9300,
      0x00c2, // STS UCSR0C, R16
      0xe008, // LDI R16, 0x08 (TXEN0)
      0x9300,
      0x00c1, // STS UCSR0B, R16
      0xe40d, // LDI R16, 'M' (0x4D)
      0x9300,
      0x00c6, // STS UDR0, R16
      0xcfff, // RJMP .
    ])

    const emu = new AvrEmulator({ mcu: 'atmega2560', deviceId: 'mega-1' })
    emu.loadHex(megaHex)

    const events = emu.runSlice(5_000_000n)
    expect(emu.getPinState('D13')).toBe('output_high')
    expect(
      events.some((e) => e.type === 'pin:change' && e.pinId === 'D13' && e.level === true),
    ).toBe(true)
    expect(events.some((e) => e.type === 'uart:tx' && e.byte === 0x4d)).toBe(true)
  })
})

describe('AvrEmulator (ATmega2560)', () => {
  it('runs the Arduino Blink sketch compiled for the Mega without resetting (stack at RAMEND 0x21FF)', () => {
    // The default Blink as the app compiles it for a Mega 2560 (arduino:avr:mega). Before the
    // data space covered 0x2100-0x21FF, every RET read the stack outside the array and the MCU
    // reset about every 330 cycles, so D13 never toggled.
    const hex = readFileSync(new URL('./fixtures/blink-mega2560.hex', import.meta.url), 'utf8')
    const emu = new AvrEmulator({ mcu: 'atmega2560', deviceId: 'mega-1' })
    expect(emu.cpu.data.length).toBe(0x2200)
    emu.loadHex(hex)
    const d13: { timeNs: bigint; level: boolean | null }[] = []
    for (let i = 0; i < 2600; i++) {
      for (const ev of emu.runSlice(1_000_000n)) {
        if (ev.type === 'pin:change' && ev.pinId === 'D13') d13.push(ev)
      }
    }
    // pinMode(OUTPUT) gives output_low, then HIGH/LOW every 500 ms.
    const levels = d13.filter((e) => e.level !== null)
    expect(levels.length).toBeGreaterThanOrEqual(5)
    const highs = levels.filter((e) => e.level === true).map((e) => Number(e.timeNs) / 1e6)
    expect(highs[1]! - highs[0]!).toBeGreaterThan(990)
    expect(highs[1]! - highs[0]!).toBeLessThan(1010)
  })
})

describe('Comlink worker RPC layer', () => {
  it('runs the Serial "hello" fixture over Comlink MessageChannel + SimScheduler', async () => {
    const channel = new MessageChannel()
    Comlink.expose(createAvrWorkerTarget(), channel.port1)
    const api = wrapAvrWorker(channel.port2)

    try {
      await api.init({ mcu: 'atmega328p', deviceId: 'uno-worker' })
      await api.load(SERIAL_HELLO_ATMEGA328P_HEX)

      const scheduler = new SimScheduler({ seed: 7, sliceNs: 1_000_000n })
      scheduler.registerDevice(createAvrWorkerSimDevice(api, { id: 'uno-worker' }))
      await scheduler.runFor(20_000_000n)

      const tx = scheduler.bus
        .getLog()
        .filter((e) => e.type === 'uart:tx')
        .map((e) => e.byte)
      expect(String.fromCharCode(...tx)).toBe('hello\n')
      expect(await api.getTimeNs()).toBe(20_000_000n)
    } finally {
      api[Comlink.releaseProxy]()
      channel.port1.close()
      channel.port2.close()
    }
  })
})
