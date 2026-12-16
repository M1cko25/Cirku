import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CPU, avrInstruction } from 'avr8js'
import { describe, expect, it } from 'vitest'
import { createRng } from '@cirku/sim-core'
import {
  FAST_INSTRUCTION_AVR8JS_VERSION,
  INSTRUCTION_BRANCH_COUNT,
  OPCODE_BRANCH,
  avrInstructionFast,
} from './fastInstruction.generated'
import { AvrEmulator } from './AvrEmulator'
import { BLINK_ATMEGA328P_HEX, SERIAL_HELLO_ATMEGA328P_HEX } from '../fixtures/index'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

/** Fill registers, SRAM and the two program words at `pc` from a seeded RNG. */
function seedCpu(cpu: CPU, rng: () => number, opcode: number, nextWord: number, pc: number) {
  cpu.reset()
  for (let i = 0; i < cpu.data.length; i++) cpu.data[i] = Math.floor(rng() * 256)
  // Keep SP inside SRAM so pushes and pops stay in bounds.
  cpu.SP = 0x300 + Math.floor(rng() * 0x400)
  cpu.progMem.fill(0)
  cpu.pc = pc
  cpu.cycles = 1000
  cpu.progMem[pc] = opcode
  cpu.progMem[pc + 1] = nextWord
}

describe('table-decoded avr8js instruction loop (fastInstruction.generated.ts)', () => {
  it('is generated from the installed avr8js and up to date', () => {
    const pkg = execFileSync(process.execPath, ['-p', "require('avr8js/package.json').version"], {
      cwd: join(root, 'packages/emulators'),
      encoding: 'utf8',
    }).trim()
    expect(FAST_INSTRUCTION_AVR8JS_VERSION).toBe(pkg)
    const out = execFileSync(
      process.execPath,
      [join(root, 'tools/avr/gen-fast-instruction.mjs'), '--check'],
      { encoding: 'utf8' },
    )
    expect(out).toContain('up to date')
  }, 30_000)

  it('maps every opcode to an instruction branch', () => {
    let unmatched = 0
    for (let op = 0; op < 0x10000; op++) {
      expect(OPCODE_BRANCH[op]!).toBeLessThanOrEqual(INSTRUCTION_BRANCH_COUNT)
      if (OPCODE_BRANCH[op] === 0) unmatched++
    }
    // Undefined opcodes fall through every test in avr8js too (they act as a NOP).
    expect(unmatched).toBeLessThan(0x10000 / 4)
  })

  it('gives the same CPU state as avr8js for every one of the 65,536 opcodes', () => {
    const rng = createRng(31337)
    const a = new CPU(new Uint16Array(0x4000), 2048)
    const b = new CPU(new Uint16Array(0x4000), 2048)
    let wdrA = 0
    let wdrB = 0
    a.onWatchdogReset = () => void wdrA++
    b.onWatchdogReset = () => void wdrB++
    const mismatches: string[] = []
    for (let op = 0; op < 0x10000; op++) {
      // One random machine state per opcode (registers, SRAM, SREG, SP, the next program word).
      const state = rng.next()
      const nextWord = Math.floor(rng.next() * 0x10000)
      const pc = 0x100 + Math.floor(rng.next() * 0x1000)
      let s1 = state
      let s2 = state
      const r1 = () => ((s1 = (s1 * 9301 + 49297) % 233280), s1 / 233280)
      const r2 = () => ((s2 = (s2 * 9301 + 49297) % 233280), s2 / 233280)
      seedCpu(a, r1, op, nextWord, pc)
      seedCpu(b, r2, op, nextWord, pc)
      avrInstruction(a)
      avrInstructionFast(b)
      if (
        a.pc !== b.pc ||
        a.cycles !== b.cycles ||
        wdrA !== wdrB ||
        !a.data.every((v, i) => v === b.data[i])
      ) {
        mismatches.push(op.toString(16))
      }
    }
    expect(mismatches).toEqual([])
  }, 120_000)

  it('runs firmware identically to the stock avr8js loop (pins, serial, cycles)', () => {
    for (const hex of [BLINK_ATMEGA328P_HEX, SERIAL_HELLO_ATMEGA328P_HEX]) {
      const stock = new AvrEmulator({ core: 'avr8js' })
      const fast = new AvrEmulator({ core: 'fast' })
      stock.loadHex(hex)
      fast.loadHex(hex)
      for (let i = 0; i < 1200; i++) {
        expect(fast.runSlice(1_000_000n)).toEqual(stock.runSlice(1_000_000n))
        expect(fast.cycles).toBe(stock.cycles)
      }
      expect(Array.from(fast.cpu.data)).toEqual(Array.from(stock.cpu.data))
    }
  }, 60_000)
})
