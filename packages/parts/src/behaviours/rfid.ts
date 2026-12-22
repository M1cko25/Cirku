import type {
  PartBehaviourModule,
  PartBehaviourOutputs,
  RfidCardHandle,
  SimVec3,
  SpiSlaveBehaviour,
} from '../sdk'
import {
  formatRfidUid,
  parseRfidUid,
  RFID_CARD_PART_IDS,
  RFID_READER_PART_ID,
} from '../rfidUid'
import { isSupplied } from './electrical'

/**
 * RFID (ISO 14443A, 13.56 MHz): MIFARE Classic 1K cards and tags, and the MFRC522 reader chip of the
 * RC522 module, at register level, so the stock Arduino `MFRC522` library runs on it unchanged.
 *
 * The chip handles the FIFO, the CRC coprocessor, the receive timer, the interrupt flags and the
 * commands Idle, Mem, CalcCRC, Transmit, Receive, Transceive, MFAuthent and SoftReset. The Crypto1
 * cipher itself is not modelled: `MFAuthent` checks the key and the card then answers in clear.
 * Sector access bits are stored but not enforced (either key opens a sector).
 */

const FALLBACK_UID: readonly number[] = [0xde, 0xad, 0xbe, 0xef]

/** ISO 14443-3 CRC_A (`preset` 0x6363), low byte first on the air. */
export function rfidCrc16(data: ArrayLike<number>, preset = 0x6363): number {
  let crc = preset
  for (let i = 0; i < data.length; i++) {
    let b = (data[i]! ^ crc) & 0xff
    b = (b ^ (b << 4)) & 0xff
    crc = ((crc >> 8) ^ (b << 8) ^ (b << 3) ^ (b >> 4)) & 0xffff
  }
  return crc
}

function withCrc(data: readonly number[]): number[] {
  const crc = rfidCrc16(data)
  return [...data, crc & 0xff, crc >> 8]
}

/** What a card sends back: whole bytes, or a 4-bit ACK / NAK. */
interface CardReply {
  readonly bytes: readonly number[]
  readonly lastBits: number
}

const ACK: CardReply = { bytes: [0x0a], lastBits: 4 }
const NAK: CardReply = { bytes: [0x04], lastBits: 4 }

type CardState = 'idle' | 'ready1' | 'ready2' | 'active' | 'halt'

/** A MIFARE Classic 1K card: 16 sectors of 4 blocks of 16 bytes. */
export class MifareClassicCard implements RfidCardHandle {
  readonly id: string
  readonly uid: readonly number[]
  readonly #mem = new Uint8Array(1024)
  #state: CardState = 'idle'
  /** The card was halted before the current wake-up: it goes back to `halt`, not `idle`. */
  #wokenFromHalt = false
  #authSector = -1
  /** Second half of a WRITE or a value command. */
  #pending: { readonly op: number; readonly block: number } | null = null
  /** Transfer buffer of the value commands. */
  #value: { value: number; addr: number } | null = null

  constructor(id: string, uid: readonly number[]) {
    this.id = id
    this.uid = [...uid]
    this.resetMemory()
  }

  get uidText(): string {
    return formatRfidUid(this.uid)
  }

  /** Factory contents: UID block, empty data, default keys (FF FF FF FF FF FF). */
  resetMemory(): void {
    this.#mem.fill(0)
    const uid = this.uid
    const head =
      uid.length === 4
        ? [...uid, uid[0]! ^ uid[1]! ^ uid[2]! ^ uid[3]!, 0x08, 0x04, 0x00]
        : [...uid, 0x08, 0x44, 0x00]
    this.#mem.set(head, 0)
    for (let s = 0; s < 16; s++) {
      this.#mem.fill(0xff, s * 64 + 48, s * 64 + 64)
      this.#mem.set([0xff, 0x07, 0x80, 0x69], s * 64 + 54)
    }
    this.powerOff()
  }

  /** Out of the reader's field: the card loses its state but keeps its memory. */
  powerOff(): void {
    this.#state = 'idle'
    this.#wokenFromHalt = false
    this.#authSector = -1
    this.#pending = null
    this.#value = null
  }

  /** Whether the card would answer this REQA / WUPA now. */
  answersWake(command: number): boolean {
    return this.#state === 'idle' || (command === 0x52 && this.#state === 'halt')
  }

  get selected(): boolean {
    return this.#state === 'active'
  }

  /** Bytes of one block (tests, inspector). */
  readBlock(block: number): Uint8Array {
    return this.#mem.slice(block * 16, block * 16 + 16)
  }

  /** The reader's `MFAuthent`: true when the key opens the block's sector. */
  authenticate(useKeyB: boolean, block: number, key: readonly number[]): boolean {
    this.#pending = null
    if (this.#state !== 'active' || block > 63) return false
    const at = (block >> 2) * 64 + 48 + (useKeyB ? 10 : 0)
    for (let i = 0; i < 6; i++) {
      if (this.#mem[at + i] !== key[i]) {
        this.#drop()
        return false
      }
    }
    this.#authSector = block >> 2
    return true
  }

  /** One frame from the reader; null = the card stays silent. `encrypted`: MFCrypto1On is set. */
  receive(frame: readonly number[], lastBits: number, encrypted: boolean): CardReply | null {
    const op = frame[0]
    if (frame.length === 1 && lastBits === 7 && (op === 0x26 || op === 0x52)) {
      if (!this.answersWake(op)) {
        this.#drop()
        return null
      }
      this.#wokenFromHalt = this.#state === 'halt'
      this.#authSector = -1
      this.#pending = null
      this.#state = 'ready1'
      return { bytes: [this.uid.length === 7 ? 0x44 : 0x04, 0x00], lastBits: 0 }
    }
    if (this.#state === 'ready1' || this.#state === 'ready2') return this.#anticollision(frame)
    if (this.#state !== 'active') return null
    // After authentication the card only understands encrypted frames.
    if (this.#authSector >= 0 && !encrypted) {
      this.#drop()
      return null
    }
    return this.#command(frame)
  }

  #drop(): void {
    if (this.#state !== 'halt') this.#state = this.#wokenFromHalt ? 'halt' : 'idle'
    this.#authSector = -1
    this.#pending = null
  }

  #anticollision(frame: readonly number[]): CardReply | null {
    const level2 = this.#state === 'ready2'
    const double = this.uid.length === 7
    if (frame[0] !== (level2 ? 0x95 : 0x93)) {
      this.#drop()
      return null
    }
    const part = !double ? this.uid : level2 ? this.uid.slice(3) : [0x88, ...this.uid.slice(0, 3)]
    const full = [...part, part[0]! ^ part[1]! ^ part[2]! ^ part[3]!]
    if (frame[1] === 0x20) return { bytes: full, lastBits: 0 }
    if (frame[1] !== 0x70 || !crcOk(frame) || full.some((b, i) => frame[2 + i] !== b)) {
      this.#drop()
      return null
    }
    if (double && !level2) {
      this.#state = 'ready2'
      return { bytes: withCrc([0x04]), lastBits: 0 }
    }
    this.#state = 'active'
    return { bytes: withCrc([0x08]), lastBits: 0 }
  }

  #command(frame: readonly number[]): CardReply | null {
    if (!crcOk(frame)) {
      this.#pending = null
      return NAK
    }
    if (this.#pending) return this.#secondHalf(frame.slice(0, -2))
    const [op = 0, block = 0] = frame
    if (op === 0x50 && block === 0) {
      this.#state = 'halt'
      this.#authSector = -1
      return null
    }
    const known = [0x30, 0xa0, 0xb0, 0xc0, 0xc1, 0xc2].includes(op)
    if (!known) {
      this.#drop()
      return null
    }
    if (block > 63 || block >> 2 !== this.#authSector) {
      this.#drop()
      return NAK
    }
    const trailer = (block & 3) === 3
    switch (op) {
      case 0x30: {
        const data = [...this.readBlock(block)]
        // Key A never reads back.
        if (trailer) data.fill(0, 0, 6)
        return { bytes: withCrc(data), lastBits: 0 }
      }
      case 0xa0:
        if (block === 0) return NAK // manufacturer block
        this.#pending = { op, block }
        return ACK
      case 0xb0: {
        if (!this.#value || trailer || block === 0) return NAK
        this.#writeValue(block, this.#value)
        this.#value = null
        return ACK
      }
      default:
        if (trailer || !this.#readValue(block)) return NAK
        this.#pending = { op, block }
        return ACK
    }
  }

  #secondHalf(data: readonly number[]): CardReply | null {
    const { op, block } = this.#pending!
    this.#pending = null
    if (op === 0xa0) {
      if (data.length !== 16) return NAK
      this.#mem.set(data, block * 16)
      return ACK
    }
    if (data.length !== 4) return NAK
    const operand = data[0]! | (data[1]! << 8) | (data[2]! << 16) | (data[3]! << 24)
    const from = this.#readValue(block)!
    const delta = op === 0xc1 ? operand : op === 0xc0 ? -operand : 0
    this.#value = { value: (from.value + delta) | 0, addr: from.addr }
    return null // success is silence here; the reader waits for its timeout
  }

  #readValue(block: number): { value: number; addr: number } | null {
    const v = new DataView(this.#mem.buffer, block * 16, 16)
    const value = v.getInt32(0, true)
    const addr = v.getUint8(12)
    const ok =
      v.getInt32(4, true) === ~value &&
      v.getInt32(8, true) === value &&
      v.getUint8(13) === (~addr & 0xff) &&
      v.getUint8(14) === addr &&
      v.getUint8(15) === (~addr & 0xff)
    return ok ? { value, addr } : null
  }

  #writeValue(block: number, x: { value: number; addr: number }): void {
    const v = new DataView(this.#mem.buffer, block * 16, 16)
    v.setInt32(0, x.value, true)
    v.setInt32(4, ~x.value, true)
    v.setInt32(8, x.value, true)
    for (let i = 0; i < 4; i++) v.setUint8(12 + i, i & 1 ? ~x.addr & 0xff : x.addr)
  }
}

function crcOk(frame: readonly number[]): boolean {
  if (frame.length < 3) return false
  const crc = rfidCrc16(frame.slice(0, -2))
  return frame.at(-2) === (crc & 0xff) && frame.at(-1) === crc >> 8
}

// ------------------------------------------------------------------ cards near readers

interface CardPlace {
  readonly card: MifareClassicCard
  readonly home: SimVec3
  moved: SimVec3 | null
  /** Held on (or tapped against) one reader. `untilNs` null = until released. */
  held: { readonly readerId: string; readonly untilNs: bigint | null } | null
}

/**
 * Where the project's cards are during a run, shared by every reader (and board) of the session: a
 * card written at one reader reads back the same at another.
 */
export class RfidField {
  readonly #cards = new Map<string, CardPlace>()

  constructor(
    parts: readonly {
      readonly id: string
      readonly partId: string
      readonly properties: Readonly<Record<string, unknown>>
      readonly transform: { readonly position: SimVec3 }
    }[],
    defaultUid: (partId: string) => unknown = () => undefined,
  ) {
    for (const p of parts) {
      if (!RFID_CARD_PART_IDS.has(p.partId)) continue
      const uid =
        parseRfidUid(p.properties.uid) ?? parseRfidUid(defaultUid(p.partId)) ?? FALLBACK_UID
      this.#cards.set(p.id, {
        card: new MifareClassicCard(p.id, uid),
        home: p.transform.position,
        moved: null,
        held: null,
      })
    }
  }

  getCard(cardId: string): MifareClassicCard | undefined {
    return this.#cards.get(cardId)?.card
  }

  /** The card was dragged to `position`; null puts it back where the project has it. */
  move(cardId: string, position: SimVec3 | null): void {
    const c = this.#cards.get(cardId)
    if (c) c.moved = position
  }

  /** Put the card on a reader until `untilNs` (null: until `release`). */
  hold(cardId: string, readerId: string, untilNs: bigint | null): void {
    const c = this.#cards.get(cardId)
    if (c) c.held = { readerId, untilNs }
  }

  release(cardId: string): void {
    const c = this.#cards.get(cardId)
    if (c) c.held = null
  }

  /** Cards in a reader's field, nearest first (ties by id). */
  cardsAt(
    readerId: string,
    position: SimVec3,
    rangeM: number,
    timeNs: bigint,
  ): MifareClassicCard[] {
    const found: { card: MifareClassicCard; d: number }[] = []
    for (const c of this.#cards.values()) {
      if (c.held && c.held.untilNs !== null && timeNs >= c.held.untilNs) c.held = null
      if (c.held) {
        if (c.held.readerId === readerId) found.push({ card: c.card, d: 0 })
        continue
      }
      const at = c.moved ?? c.home
      const d = Math.hypot(at[0] - position[0], at[1] - position[1], at[2] - position[2])
      if (d <= rangeM) found.push({ card: c.card, d })
    }
    found.sort((a, b) => a.d - b.d || (a.card.id < b.card.id ? -1 : 1))
    return found.map((f) => f.card)
  }

  /** New run: every card back home with factory memory. */
  reset(): void {
    for (const c of this.#cards.values()) {
      c.moved = null
      c.held = null
      c.card.resetMemory()
    }
  }
}

// ------------------------------------------------------------------ MFRC522

const Reg = {
  Command: 0x01,
  ComIEn: 0x02,
  DivIEn: 0x03,
  ComIrq: 0x04,
  DivIrq: 0x05,
  Error: 0x06,
  Status1: 0x07,
  Status2: 0x08,
  FifoData: 0x09,
  FifoLevel: 0x0a,
  Control: 0x0c,
  BitFraming: 0x0d,
  Mode: 0x11,
  TxMode: 0x12,
  RxMode: 0x13,
  TxControl: 0x14,
  CrcResultH: 0x21,
  CrcResultL: 0x22,
  TMode: 0x2a,
  TPrescaler: 0x2b,
  TReloadH: 0x2c,
  TReloadL: 0x2d,
  AutoTest: 0x36,
  Version: 0x37,
} as const

const Cmd = {
  Idle: 0x0,
  Mem: 0x1,
  CalcCrc: 0x3,
  Transmit: 0x4,
  NoChange: 0x7,
  Receive: 0x8,
  Transceive: 0xc,
  MfAuthent: 0xe,
  SoftReset: 0xf,
} as const

const Irq = { Timer: 0x01, Err: 0x02, Idle: 0x10, Rx: 0x20, Tx: 0x40 } as const

/** Register values after a reset that are not 0 (datasheet section 9.2). */
const RESET_VALUES: readonly (readonly [number, number])[] = [
  [Reg.Command, 0x20],
  [Reg.ComIEn, 0x80],
  [Reg.ComIrq, 0x14],
  [Reg.Status1, 0x21],
  [0x0b, 0x08],
  [Reg.Control, 0x10],
  [0x0e, 0x80],
  [Reg.Mode, 0x3f],
  [Reg.TxControl, 0x80],
  [0x16, 0x10],
  [0x17, 0x84],
  [0x18, 0x84],
  [0x19, 0x4d],
  [Reg.CrcResultH, 0xff],
  [Reg.CrcResultL, 0xff],
  [0x24, 0x26],
  [0x26, 0x48],
  [0x27, 0x88],
  [0x28, 0x20],
  [0x29, 0x20],
]

/** Self-test result of a version 2.0 chip (MFRC522 datasheet, section 16.1.1). */
const SELF_TEST_V2: readonly number[] = [
  0x00, 0xeb, 0x66, 0xba, 0x57, 0xbf, 0x23, 0x95, 0xd0, 0xe3, 0x0d, 0x3d, 0x27, 0x89, 0x5c, 0xde,
  0x9d, 0x3b, 0xa7, 0x00, 0x21, 0x5b, 0x89, 0x82, 0x51, 0x3a, 0xeb, 0x02, 0x0c, 0xa5, 0x00, 0x49,
  0x7c, 0x84, 0x4d, 0xb3, 0xcc, 0xd2, 0x1b, 0x81, 0x5d, 0x48, 0x76, 0xd5, 0x71, 0x61, 0x21, 0xa9,
  0x86, 0x96, 0x83, 0x38, 0xcf, 0x9d, 0x5b, 0x6d, 0xdc, 0x15, 0xba, 0x3e, 0x7d, 0x95, 0x3b, 0x2f,
]

const CARRIER_HZ = 13_560_000
/** One bit at 106 kBd. */
const BIT_NS = 9_440
/** Card answer delay (frame delay time, about 87 us). */
const FRAME_DELAY_NS = 87_000

function airtimeNs(bytes: number, lastBits: number): number {
  // Start and stop, 8 bits + parity per byte.
  return ((lastBits ? bytes - 1 : bytes) * 9 + lastBits + 2) * BIT_NS
}

/** What the chip does when a frame, an answer or the timer comes due. */
interface ChipEvent {
  readonly atNs: bigint
  readonly run: () => void
}

/** The reader chip as an SPI slave. Pure: time only comes in through the calls. */
export class Mfrc522 {
  readonly #reg = new Uint8Array(0x40)
  #fifo: number[] = []
  #events: ChipEvent[] = []
  #cards: readonly MifareClassicCard[] = []
  /** The card that answered the last wake-up. */
  #current: MifareClassicCard | null = null
  #command: number = Cmd.Idle
  #address = 0
  #first = true
  #reading = false
  #lastRead = -1

  constructor() {
    this.reset()
  }

  reset(): void {
    if (this.fieldOn) this.#fieldOff()
    this.#reg.fill(0)
    for (const [r, v] of RESET_VALUES) this.#reg[r] = v
    this.#reg[Reg.Version] = 0x92
    this.#fifo = []
    this.#events = []
    this.#command = Cmd.Idle
  }

  /** The antenna is on: cards near it have power. */
  get fieldOn(): boolean {
    return (this.#reg[Reg.TxControl]! & 0x03) !== 0
  }

  /** Cards near the antenna now, nearest first. */
  setCards(cards: readonly MifareClassicCard[]): void {
    if (this.fieldOn) for (const old of this.#cards) if (!cards.includes(old)) old.powerOff()
    if (this.#current && !cards.includes(this.#current)) this.#current = null
    this.#cards = cards
  }

  /** Level of the IRQ pin. */
  irqLevel(timeNs: bigint): boolean {
    this.#advance(timeNs)
    return (this.#reg[Reg.ComIEn]! & 0x80) !== 0 ? !this.#irqPending() : this.#irqPending()
  }

  #irqPending(): boolean {
    return (
      (this.#reg[Reg.ComIrq]! & this.#reg[Reg.ComIEn]! & 0x7f) !== 0 ||
      (this.#reg[Reg.DivIrq]! & this.#reg[Reg.DivIEn]! & 0x14) !== 0
    )
  }

  select(): void {
    this.#first = true
  }

  /** One SPI byte. The first is the address (bit 7 = read); see datasheet section 8.1.2. */
  transfer(byte: number, timeNs: bigint): number {
    this.#advance(timeNs)
    if (this.#first) {
      this.#first = false
      this.#reading = (byte & 0x80) !== 0
      this.#address = (byte >> 1) & 0x3f
      return 0
    }
    if (!this.#reading) {
      this.#write(this.#address, byte, timeNs)
      this.#lastRead = -1
      return 0
    }
    const value = this.#read(this.#address)
    this.#lastRead = this.#address
    this.#address = (byte >> 1) & 0x3f
    return value
  }

  /**
   * When the master just polled the interrupt flags and nothing can change before the next event:
   * the time until that event. A guest board may skip ahead instead of polling thousands of times.
   */
  idleNs(timeNs: bigint): bigint {
    if (this.#lastRead !== Reg.ComIrq || this.#events.length === 0) return 0n
    const wait = this.#events[0]!.atNs - timeNs
    return wait > 0n ? wait : 0n
  }

  #fieldOff(): void {
    for (const c of this.#cards) c.powerOff()
    this.#current = null
  }

  #schedule(atNs: bigint, run: () => void): void {
    this.#events.push({ atNs, run })
    this.#events.sort((a, b) => (a.atNs < b.atNs ? -1 : a.atNs > b.atNs ? 1 : 0))
  }

  #advance(timeNs: bigint): void {
    while (this.#events.length > 0 && this.#events[0]!.atNs <= timeNs) this.#events.shift()!.run()
  }

  #raise(bits: number): void {
    this.#reg[Reg.ComIrq] = this.#reg[Reg.ComIrq]! | bits
  }

  #read(r: number): number {
    switch (r) {
      case Reg.FifoData:
        return this.#fifo.shift() ?? 0
      case Reg.FifoLevel:
        return this.#fifo.length
      case Reg.Command:
        return (this.#reg[Reg.Command]! & 0x30) | this.#command
      case Reg.Status1: {
        const crcReady = this.#reg[Reg.DivIrq]! & 0x04 ? 0x20 : 0
        return crcReady | (this.#irqPending() ? 0x10 : 0) | (this.#fifo.length <= 8 ? 0x01 : 0)
      }
      default:
        return this.#reg[r]!
    }
  }

  #write(r: number, v: number, timeNs: bigint): void {
    switch (r) {
      case Reg.Command:
        this.#reg[r] = v & 0x30
        this.#start(v & 0x0f, timeNs)
        return
      case Reg.ComIrq:
      case Reg.DivIrq:
        // Bit 7 chooses between setting and clearing the marked bits.
        this.#reg[r] = v & 0x80 ? this.#reg[r]! | (v & 0x7f) : this.#reg[r]! & ~v
        return
      case Reg.FifoData:
        if (this.#fifo.length < 64) this.#fifo.push(v)
        else this.#reg[Reg.Error] = this.#reg[Reg.Error]! | 0x10
        return
      case Reg.FifoLevel:
        if (v & 0x80) {
          this.#fifo = []
          this.#reg[Reg.Error] = this.#reg[Reg.Error]! & ~0x10
        }
        return
      case Reg.BitFraming:
        this.#reg[r] = v & 0x7f
        if (v & 0x80 && this.#command === Cmd.Transceive) this.#transceive(timeNs)
        return
      case Reg.Status2:
        // MFCrypto1On can only be cleared by software.
        this.#reg[r] = (v & 0xc0) | (this.#reg[r]! & v & 0x08)
        return
      case Reg.TxControl:
        this.#reg[r] = v
        if (!this.fieldOn) this.#fieldOff()
        return
      case Reg.Control:
        if (v & 0x80) this.#events = this.#events.filter((e) => e.run !== this.#timerFired)
        if (v & 0x40) this.#startTimer(timeNs)
        return
      case Reg.Error:
      case Reg.Status1:
      case Reg.CrcResultH:
      case Reg.CrcResultL:
      case Reg.Version:
        return // read only
      default:
        this.#reg[r] = v
    }
  }

  #start(command: number, timeNs: bigint): void {
    if (command === Cmd.NoChange) return
    // A new command stops the one that was running, and what it was waiting for.
    this.#events = []
    this.#command = command
    switch (command) {
      case Cmd.Mem:
        this.#fifo.splice(0, 25)
        this.#finish()
        return
      case Cmd.CalcCrc:
        this.#calcCrc()
        return
      case Cmd.Transmit:
        this.#send(timeNs)
        this.#finish()
        return
      case Cmd.MfAuthent:
        this.#authenticate(timeNs)
        return
      case Cmd.SoftReset: {
        this.reset()
        return
      }
      default:
    }
  }

  /** A command ended by itself: back to Idle with the IdleIRq flag. */
  #finish(): void {
    this.#command = Cmd.Idle
    this.#raise(Irq.Idle)
  }

  #calcCrc(): void {
    const data = this.#fifo
    if ((this.#reg[Reg.AutoTest]! & 0x0f) === 0x09) {
      this.#fifo = [...SELF_TEST_V2]
    } else {
      const presets = [0x0000, 0x6363, 0xa671, 0xffff]
      const crc = rfidCrc16(data, presets[this.#reg[Reg.Mode]! & 3])
      this.#reg[Reg.CrcResultH] = crc >> 8
      this.#reg[Reg.CrcResultL] = crc & 0xff
      this.#fifo = []
    }
    this.#reg[Reg.DivIrq] = this.#reg[Reg.DivIrq]! | 0x04
  }

  readonly #timerFired = (): void => this.#raise(Irq.Timer)

  #startTimer(fromNs: bigint): void {
    const prescaler = ((this.#reg[Reg.TMode]! & 0x0f) << 8) | this.#reg[Reg.TPrescaler]!
    const reload = (this.#reg[Reg.TReloadH]! << 8) | this.#reg[Reg.TReloadL]!
    const ns = ((2 * prescaler + 1) * (reload + 1) * 1e9) / CARRIER_HZ
    this.#schedule(fromNs + BigInt(Math.round(ns)), this.#timerFired)
  }

  #stopTimer(): void {
    this.#events = this.#events.filter((e) => e.run !== this.#timerFired)
  }

  /** Puts the FIFO on the air; returns the frame and when its last bit is out. */
  #send(timeNs: bigint): { frame: number[]; lastBits: number; endNs: bigint } {
    const frame = this.#fifo
    this.#fifo = []
    if (this.#reg[Reg.TxMode]! & 0x80) {
      const crc = rfidCrc16(frame)
      frame.push(crc & 0xff, crc >> 8)
    }
    const lastBits = this.#reg[Reg.BitFraming]! & 0x07
    const endNs = timeNs + BigInt(airtimeNs(frame.length, lastBits))
    this.#schedule(endNs, () => this.#raise(Irq.Tx))
    return { frame, lastBits, endNs }
  }

  #transceive(timeNs: bigint): void {
    this.#events = []
    this.#reg[Reg.Error] = 0
    const { frame, lastBits, endNs } = this.#send(timeNs)
    if (this.#reg[Reg.TMode]! & 0x80) this.#startTimer(endNs)
    const reply = this.fieldOn ? this.#toCards(frame, lastBits) : null
    if (!reply) return
    const rxNs = FRAME_DELAY_NS + airtimeNs(reply.bytes.length, reply.lastBits)
    this.#schedule(endNs + BigInt(rxNs), () => {
      this.#stopTimer()
      let bytes = [...reply.bytes]
      if (this.#reg[Reg.RxMode]! & 0x80 && reply.lastBits === 0) {
        if (!crcOk(bytes)) this.#reg[Reg.Error] = this.#reg[Reg.Error]! | 0x04
        bytes = bytes.slice(0, -2)
      }
      this.#fifo.push(...bytes)
      this.#reg[Reg.Control] = (this.#reg[Reg.Control]! & ~0x07) | reply.lastBits
      this.#raise(Irq.Rx)
    })
  }

  /**
   * Every card hears a wake-up; the nearest one that answers is the one the reader talks to (a
   * stand-in for bit collisions, so several cards on a reader are read one after the other).
   */
  #toCards(frame: readonly number[], lastBits: number): CardReply | null {
    const wake = frame.length === 1 && lastBits === 7
    if (wake) {
      const next = this.#cards.find((c) => c.answersWake(frame[0]!)) ?? null
      if (this.#current && this.#current !== next) this.#current.receive(frame, lastBits, false)
      this.#current = next
    }
    const encrypted = (this.#reg[Reg.Status2]! & 0x08) !== 0
    return this.#current?.receive(frame, lastBits, encrypted) ?? null
  }

  #authenticate(timeNs: bigint): void {
    this.#reg[Reg.Error] = 0
    const data = this.#fifo
    this.#fifo = []
    if (this.#reg[Reg.TMode]! & 0x80) this.#startTimer(timeNs + BigInt(airtimeNs(4, 0)))
    const card = this.#current
    if (data.length < 12 || !card || !this.fieldOn) return
    const uidOk = card.uid.slice(-4).every((b, i) => data[8 + i] === b)
    if (!uidOk || !card.authenticate(data[0] === 0x61, data[1]!, data.slice(2, 8))) return
    // Three passes on the air take about 1 ms.
    this.#schedule(timeNs + 1_000_000n, () => {
      this.#stopTimer()
      this.#reg[Reg.Status2] = this.#reg[Reg.Status2]! | 0x08
      this.#finish()
    })
  }
}

// ------------------------------------------------------------------ reader part

/** Lowest supply the module works from (the MFRC522 needs 2.5 V to 3.6 V). */
const MIN_SUPPLY_V = 2.5

export const rfidReaderBehaviour: PartBehaviourModule = {
  partIds: [RFID_READER_PART_ID],
  fidelity: 'behavioural',
  create() {
    const chip = new Mfrc522()
    let powered = false
    let held = false
    const spi: SpiSlaveBehaviour = {
      pins: { cs: 'SDA', sck: 'SCK', mosi: 'MOSI', miso: 'MISO' },
      select: () => chip.select(),
      deselect: () => {},
      transfer: (byte, timeNs) => (powered && !held ? chip.transfer(byte, timeNs) : 0),
      idleNs: (timeNs) => (powered && !held ? chip.idleNs(timeNs) : 0n),
      // NRSTPD has a pull-up on the module: only a pin driven LOW holds the chip in reset.
      pinEdge: (edge) => {
        if (edge.pinId !== 'RST') return
        held = edge.mode === 'output_low'
        if (held) chip.reset()
      },
    }
    return {
      spi,
      step(inputs): PartBehaviourOutputs {
        const on = isSupplied(inputs.pins.VCC, inputs.pins.GND, MIN_SUPPLY_V)
        if (!on && powered) chip.reset()
        powered = on
        held = inputs.pins.RST?.level === 'low'
        if (held) chip.reset()
        const cards = powered ? ((inputs.rfidCards ?? []) as readonly MifareClassicCard[]) : []
        chip.setCards(cards)
        const card = cards[0]
        return {
          ...(powered
            ? {
                pinDrives: {
                  IRQ: chip.irqLevel(inputs.timeNs)
                    ? { mode: 'output_high' as const, voltage: 3.3 }
                    : { mode: 'output_low' as const, voltage: 0 },
                },
              }
            : {}),
          visual: {
            kind: 'sensor',
            readings: {
              powered,
              fieldOn: powered && chip.fieldOn,
              cards: cards.length,
              cardId: card?.id,
              cardUid: card?.uidText,
            },
          },
        }
      },
      reset() {
        chip.reset()
        powered = false
        held = false
      },
    }
  },
}
