/**
 * WIZnet W5100 Ethernet controller as an SPI slave (step 9.12, ADR-092). Pure and deterministic:
 * it knows nothing about the network; a `W5100Host` (see `w5100Net.ts`) carries what the sockets
 * send and feeds back what arrives. The stock Arduino `Ethernet` library (2.0.2, vendored) runs on
 * it unchanged.
 *
 * Emulated: the common registers (mode, gateway, mask, MAC, IP, buffer sizes), the four sockets'
 * registers, the TX/RX ring buffers and the TCP and UDP socket commands (OPEN, LISTEN, CONNECT,
 * DISCON, CLOSE, SEND, RECV). Not emulated: ARP, IP raw and MAC raw modes, PPPoE, retransmission
 * timers (the network model does that), interrupts on the INT pin (the library polls).
 *
 * SPI framing is the W5100 one: 4 bytes per chip-select, `0xF0` (write) or `0x0F` (read), address
 * high, address low, data. A frame that starts with any other byte (the W5200/W5500 probes the
 * library tries first) is ignored and reads back 0, as a real W5100 would.
 */

export const W5100_SOCKETS = 4

const MR = 0x0000
const GAR = 0x0001
const SIPR = 0x000f
const IR = 0x0015
const RMSR = 0x001a
const TMSR = 0x001b
const SOCKET_BASE = 0x0400
const TX_BASE = 0x4000
const RX_BASE = 0x6000
const MEM_END = 0x8000

// Socket register offsets.
const SN_MR = 0x00
const SN_CR = 0x01
const SN_IR = 0x02
const SN_SR = 0x03
const SN_PORT = 0x04
const SN_DIPR = 0x0c
const SN_DPORT = 0x10
const SN_TX_FSR = 0x20
const SN_TX_RD = 0x22
const SN_TX_WR = 0x24
const SN_RX_RSR = 0x26
const SN_RX_RD = 0x28

/** `Sn_CR` commands. */
export const SockCmd = {
  OPEN: 0x01,
  LISTEN: 0x02,
  CONNECT: 0x04,
  DISCON: 0x08,
  CLOSE: 0x10,
  SEND: 0x20,
  SEND_MAC: 0x21,
  SEND_KEEP: 0x22,
  RECV: 0x40,
} as const

/** `Sn_SR` states. */
export const SockState = {
  CLOSED: 0x00,
  INIT: 0x13,
  LISTEN: 0x14,
  SYNSENT: 0x15,
  ESTABLISHED: 0x17,
  CLOSE_WAIT: 0x1c,
  UDP: 0x22,
} as const

/** `Sn_IR` bits. */
export const SockIr = {
  CON: 0x01,
  DISCON: 0x02,
  RECV: 0x04,
  TIMEOUT: 0x08,
  SEND_OK: 0x10,
} as const

const PROTO_TCP = 1
const PROTO_UDP = 2

/** What a socket asks of the world; implemented by the network side. */
export interface W5100Host {
  /** `Sn_CR` OPEN on a TCP or UDP socket (the port is in `Sn_PORT`). */
  open(socket: number, protocol: 'tcp' | 'udp', port: number): void
  tcpListen(socket: number, port: number): void
  tcpConnect(socket: number, ip: string, port: number): void
  /** Bytes the sketch sent on an established TCP socket. */
  tcpSend(socket: number, data: Uint8Array): void
  /** Graceful close (`DISCON`) or abort (`CLOSE`) of a TCP socket, or the end of a UDP one. */
  close(socket: number, graceful: boolean): void
  udpSend(socket: number, ip: string, port: number, data: Uint8Array): void
  /** The sketch consumed received data (`RECV`): more may fit now. */
  rxConsumed(socket: number): void
  /** The chip's source IP or MAC register was written. */
  addressChanged(): void
}

function ipText(b: Uint8Array, at: number): string {
  return `${b[at]}.${b[at + 1]}.${b[at + 2]}.${b[at + 3]}`
}

export class W5100 {
  /** Register and buffer memory (0x0000-0x7FFF). */
  readonly #mem = new Uint8Array(MEM_END)
  /** Bytes the chip received per socket so far (a 16-bit counter, like `Sn_RX_WR`). */
  readonly #rxWr = new Uint16Array(W5100_SOCKETS)
  /** `Sn_RX_RD` as committed by the last `RECV`. */
  readonly #rxRdCommitted = new Uint16Array(W5100_SOCKETS)
  /**
   * `Sn_TX_WR` as the chip uses it: a write only takes effect at `SEND` and reads back the value of
   * the last `SEND`. (The Ethernet library relies on it: its UDP `write()` adds an offset to the
   * pointer it reads, and writes the pointer back after every chunk.)
   */
  readonly #txWrCommitted = new Uint16Array(W5100_SOCKETS)
  host: W5100Host | null = null

  // SPI frame state.
  #selected = false
  #index = 0
  #op = 0
  #addr = 0

  constructor() {
    this.reset()
  }

  /** Power-up / `MR` reset state. */
  reset(): void {
    this.#mem.fill(0, 0, TX_BASE)
    this.#mem[RMSR] = 0x55
    this.#mem[TMSR] = 0x55
    // RTR 200 ms, RCR 8 (datasheet defaults).
    this.#mem[0x17] = 0x07
    this.#mem[0x18] = 0xd0
    this.#mem[0x19] = 0x08
    this.#rxWr.fill(0)
    this.#rxRdCommitted.fill(0)
    this.#txWrCommitted.fill(0)
    this.#index = 0
  }

  // ---------------------------------------------------------------- SPI

  select(): void {
    this.#selected = true
    this.#index = 0
  }

  deselect(): void {
    this.#selected = false
    this.#index = 0
  }

  /** One SPI byte while selected; returns the byte on MISO. */
  transfer(byte: number): number {
    if (!this.#selected) return 0
    const i = this.#index++
    if (i === 0) {
      this.#op = byte
      return 0
    }
    if (this.#op !== 0xf0 && this.#op !== 0x0f) return 0
    if (i === 1) {
      this.#addr = byte << 8
      return 0
    }
    if (i === 2) {
      this.#addr |= byte
      return 0
    }
    if (i === 3) {
      if (this.#op === 0xf0) {
        this.#write(this.#addr, byte)
        return 0
      }
      return this.#read(this.#addr)
    }
    return 0
  }

  // ---------------------------------------------------------------- register access

  /** Memory address of socket `s`'s register `off`. */
  #sn(s: number, off: number): number {
    return SOCKET_BASE + s * 0x100 + off
  }

  #u16(addr: number): number {
    return (this.#mem[addr]! << 8) | this.#mem[addr + 1]!
  }

  #setU16(addr: number, v: number): void {
    this.#mem[addr] = (v >> 8) & 0xff
    this.#mem[addr + 1] = v & 0xff
  }

  /** Size in bytes of socket `s`'s TX (or RX) buffer, from `TMSR` / `RMSR`. */
  #bufSize(reg: number, s: number): number {
    return 1024 << ((this.#mem[reg]! >> (s * 2)) & 3)
  }

  #bufBase(reg: number, base: number, s: number): number {
    let at = base
    for (let i = 0; i < s; i++) at += this.#bufSize(reg, i)
    return at
  }

  /** Per-socket buffer geometry, clamped to the 8 KB of each memory. */
  #geometry(reg: number, base: number, s: number): { start: number; size: number } {
    const start = this.#bufBase(reg, base, s)
    const size = this.#bufSize(reg, s)
    return { start, size: start + size > base + 0x2000 ? 0 : size }
  }

  #read(addr: number): number {
    if (addr >= SOCKET_BASE && addr < SOCKET_BASE + W5100_SOCKETS * 0x100) {
      const s = (addr - SOCKET_BASE) >> 8
      const off = (addr - SOCKET_BASE) & 0xff
      return this.#readSocket(s, off)
    }
    if (addr >= MEM_END) return 0
    return this.#mem[addr]!
  }

  #readSocket(s: number, off: number): number {
    switch (off) {
      case SN_CR:
        return 0 // commands complete at once
      case SN_TX_FSR:
      case SN_TX_FSR + 1: {
        const { size } = this.#geometry(TMSR, TX_BASE, s)
        const used = (this.#txWrCommitted[s]! - this.#u16(this.#sn(s, SN_TX_RD))) & 0xffff
        const free = Math.max(0, size - used)
        return off === SN_TX_FSR ? free >> 8 : free & 0xff
      }
      case SN_TX_WR:
      case SN_TX_WR + 1:
        return off === SN_TX_WR ? this.#txWrCommitted[s]! >> 8 : this.#txWrCommitted[s]! & 0xff
      case SN_RX_RSR:
      case SN_RX_RSR + 1: {
        const rsr = (this.#rxWr[s]! - this.#rxRdCommitted[s]!) & 0xffff
        return off === SN_RX_RSR ? rsr >> 8 : rsr & 0xff
      }
      default:
        return this.#mem[this.#sn(s, off)]!
    }
  }

  #write(addr: number, value: number): void {
    if (addr === MR) {
      if (value & 0x80) {
        this.#softReset()
        return
      }
      this.#mem[MR] = value & 0x1b
      return
    }
    if (addr >= TX_BASE && addr < MEM_END) {
      this.#mem[addr] = value
      return
    }
    if (addr >= SOCKET_BASE && addr < SOCKET_BASE + W5100_SOCKETS * 0x100) {
      this.#writeSocket((addr - SOCKET_BASE) >> 8, (addr - SOCKET_BASE) & 0xff, value)
      return
    }
    if (addr === IR) {
      this.#mem[IR] = this.#mem[IR]! & ~value
      return
    }
    if (addr >= 0x0030) return
    this.#mem[addr] = value
    // Source IP (0x0F-0x12) or MAC (0x09-0x0E).
    if ((addr >= SIPR && addr < SIPR + 4) || (addr >= 0x09 && addr < 0x0f)) {
      this.host?.addressChanged()
    }
  }

  #softReset(): void {
    const host = this.host
    for (let s = 0; s < W5100_SOCKETS; s++) {
      if (this.#mem[this.#sn(s, SN_SR)] !== SockState.CLOSED) host?.close(s, false)
    }
    this.reset()
    host?.addressChanged()
  }

  #writeSocket(s: number, off: number, value: number): void {
    if (off === SN_IR) {
      const a = this.#sn(s, SN_IR)
      this.#mem[a] = this.#mem[a]! & ~value
      return
    }
    if (off === SN_CR) {
      this.#command(s, value)
      return
    }
    if (off === SN_SR || off === SN_TX_FSR || off === SN_TX_FSR + 1) return
    if (off === SN_RX_RSR || off === SN_RX_RSR + 1) return
    this.#mem[this.#sn(s, off)] = value
  }

  // ---------------------------------------------------------------- commands

  #setState(s: number, state: number): void {
    this.#mem[this.#sn(s, SN_SR)] = state
  }

  #raise(s: number, bits: number): void {
    const a = this.#sn(s, SN_IR)
    this.#mem[a] = this.#mem[a]! | bits
  }

  #command(s: number, cmd: number): void {
    const host = this.host
    const sr = this.#mem[this.#sn(s, SN_SR)]!
    const port = this.#u16(this.#sn(s, SN_PORT))
    const proto = this.#mem[this.#sn(s, SN_MR)]! & 0x0f
    switch (cmd) {
      case SockCmd.OPEN:
        this.#resetPointers(s)
        if (proto === PROTO_TCP) {
          this.#setState(s, SockState.INIT)
          host?.open(s, 'tcp', port)
        } else if (proto === PROTO_UDP) {
          this.#setState(s, SockState.UDP)
          host?.open(s, 'udp', port)
        } else {
          this.#setState(s, SockState.CLOSED) // IP raw and MAC raw are not emulated
        }
        return
      case SockCmd.LISTEN:
        if (sr === SockState.INIT) {
          this.#setState(s, SockState.LISTEN)
          host?.tcpListen(s, port)
        }
        return
      case SockCmd.CONNECT:
        if (sr === SockState.INIT) {
          this.#setState(s, SockState.SYNSENT)
          host?.tcpConnect(
            s,
            ipText(this.#mem, this.#sn(s, SN_DIPR)),
            this.#u16(this.#sn(s, SN_DPORT)),
          )
        }
        return
      case SockCmd.DISCON:
        if (sr !== SockState.CLOSED) {
          host?.close(s, true)
          this.#setState(s, SockState.CLOSED)
          this.#raise(s, SockIr.DISCON)
        }
        return
      case SockCmd.CLOSE:
        if (sr !== SockState.CLOSED) host?.close(s, false)
        this.#setState(s, SockState.CLOSED)
        return
      case SockCmd.SEND:
      case SockCmd.SEND_MAC:
      case SockCmd.SEND_KEEP:
        this.#send(s, sr, proto, cmd === SockCmd.SEND_KEEP)
        return
      case SockCmd.RECV:
        this.#rxRdCommitted[s] = this.#u16(this.#sn(s, SN_RX_RD))
        host?.rxConsumed(s)
        return
      default:
    }
  }

  #resetPointers(s: number): void {
    for (const off of [SN_TX_RD, SN_TX_WR, SN_RX_RD]) this.#setU16(this.#sn(s, off), 0)
    this.#rxWr[s] = 0
    this.#rxRdCommitted[s] = 0
    this.#txWrCommitted[s] = 0
    this.#mem[this.#sn(s, SN_IR)] = 0
  }

  #send(s: number, sr: number, proto: number, keepAlive: boolean): void {
    const { start, size } = this.#geometry(TMSR, TX_BASE, s)
    const rdAddr = this.#sn(s, SN_TX_RD)
    const wr = this.#u16(this.#sn(s, SN_TX_WR))
    const rd = this.#u16(rdAddr)
    const len = size === 0 ? 0 : Math.min(size, (wr - rd) & 0xffff)
    const data = new Uint8Array(len)
    for (let i = 0; i < len; i++) data[i] = this.#mem[start + ((rd + i) & (size - 1))]!
    this.#setU16(rdAddr, wr)
    this.#txWrCommitted[s] = wr
    if (keepAlive) {
      this.#raise(s, SockIr.SEND_OK)
      return
    }
    if (proto === PROTO_TCP) {
      if (sr !== SockState.ESTABLISHED && sr !== SockState.CLOSE_WAIT) {
        this.#raise(s, SockIr.TIMEOUT)
        this.#setState(s, SockState.CLOSED)
        return
      }
      if (len > 0) this.host?.tcpSend(s, data)
    } else if (proto === PROTO_UDP) {
      const ip = ipText(this.#mem, this.#sn(s, SN_DIPR))
      this.host?.udpSend(s, ip, this.#u16(this.#sn(s, SN_DPORT)), data)
    }
    this.#raise(s, SockIr.SEND_OK)
  }

  // ---------------------------------------------------------------- the network side

  get macAddress(): string {
    return [...this.#mem.subarray(0x09, 0x0f)].map((b) => b.toString(16).padStart(2, '0')).join(':')
  }

  get ipAddress(): string {
    return ipText(this.#mem, SIPR)
  }

  get gatewayAddress(): string {
    return ipText(this.#mem, GAR)
  }

  state(s: number): number {
    return this.#mem[this.#sn(s, SN_SR)]!
  }

  protocol(s: number): 'tcp' | 'udp' | null {
    const p = this.#mem[this.#sn(s, SN_MR)]! & 0x0f
    return p === PROTO_TCP ? 'tcp' : p === PROTO_UDP ? 'udp' : null
  }

  port(s: number): number {
    return this.#u16(this.#sn(s, SN_PORT))
  }

  /** Sets the socket state (the network says the connection came up, the peer closed, ...). */
  setState(s: number, state: number): void {
    this.#setState(s, state)
  }

  raise(s: number, bits: number): void {
    this.#raise(s, bits)
  }

  /** Records the peer of a socket (an accepted connection, a datagram's sender). */
  setPeer(s: number, ip: string, port: number): void {
    const parts = ip.split('.').map((n) => Number(n) & 0xff)
    for (let i = 0; i < 4; i++) this.#mem[this.#sn(s, SN_DIPR) + i] = parts[i] ?? 0
    this.#setU16(this.#sn(s, SN_DPORT), port)
  }

  /** Free bytes in socket `s`'s receive buffer. */
  rxFree(s: number): number {
    const { size } = this.#geometry(RMSR, RX_BASE, s)
    return Math.max(0, size - ((this.#rxWr[s]! - this.#rxRdCommitted[s]!) & 0xffff))
  }

  /** Appends bytes to the receive buffer (the caller checked `rxFree`); raises `RECV`. */
  rxPush(s: number, data: Uint8Array): void {
    const { start, size } = this.#geometry(RMSR, RX_BASE, s)
    if (size === 0 || data.length === 0) return
    let wr = this.#rxWr[s]!
    for (const b of data) {
      this.#mem[start + (wr & (size - 1))] = b
      wr = (wr + 1) & 0xffff
    }
    this.#rxWr[s] = wr
    this.#raise(s, SockIr.RECV)
  }

  /** Bytes waiting in the receive buffer. */
  rxPending(s: number): number {
    return (this.#rxWr[s]! - this.#rxRdCommitted[s]!) & 0xffff
  }
}
