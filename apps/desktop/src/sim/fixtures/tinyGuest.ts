/*
 * A tiny HAL guest (ESP32 / ESP8266 WebAssembly sketch) assembled by hand, so headless tests can run
 * firmware on a guest board without a C++ toolchain. It exports `cirku_setup` / `cirku_loop` and
 * calls the `cirku.*` imports the real HAL provides (pin_mode, digital_write, digital_read, sleep_us).
 */

export type GuestOp =
  | readonly ['pin_mode', pin: number, mode: number]
  | readonly ['write', pin: number, value: 0 | 1]
  | readonly ['read', pin: number]
  | readonly ['sleep_us', us: number]

/** Arduino modes as the HAL passes them (bit 1 = output). */
export const GUEST_INPUT = 0x01
export const GUEST_OUTPUT = 0x03

function sleb(value: number | bigint): number[] {
  let v = BigInt(value)
  const out: number[] = []
  for (;;) {
    const byte = Number(v & 0x7fn)
    v >>= 7n
    if ((v === 0n && (byte & 0x40) === 0) || (v === -1n && (byte & 0x40) !== 0)) {
      out.push(byte)
      return out
    }
    out.push(byte | 0x80)
  }
}

function uleb(value: number): number[] {
  const out: number[] = []
  let v = value
  do {
    let byte = v & 0x7f
    v >>>= 7
    if (v !== 0) byte |= 0x80
    out.push(byte)
  } while (v !== 0)
  return out
}

function str(s: string): number[] {
  return [...uleb(s.length), ...[...s].map((c) => c.charCodeAt(0))]
}

function section(id: number, body: number[]): number[] {
  return [id, ...uleb(body.length), ...body]
}

const FN = { pin_mode: 0, write: 1, sleep_us: 2, read: 3 } as const

function code(ops: readonly GuestOp[]): number[] {
  const body: number[] = [0] // no locals
  for (const op of ops) {
    switch (op[0]) {
      case 'pin_mode':
        body.push(0x41, ...sleb(op[1]), 0x41, ...sleb(op[2]), 0x10, FN.pin_mode)
        break
      case 'write':
        body.push(0x41, ...sleb(op[1]), 0x41, ...sleb(op[2]), 0x10, FN.write)
        break
      case 'read':
        body.push(0x41, ...sleb(op[1]), 0x10, FN.read, 0x1a) // call, drop
        break
      case 'sleep_us':
        body.push(0x42, ...sleb(op[1]), 0x10, FN.sleep_us)
        break
    }
  }
  body.push(0x0b)
  return [...uleb(body.length), ...body]
}

/** The module bytes of a sketch whose `setup()` and `loop()` run the given operations. */
export function buildGuestWasm(setup: readonly GuestOp[], loop: readonly GuestOp[]): Uint8Array {
  const types = section(1, [
    ...uleb(4),
    0x60,
    2,
    0x7f,
    0x7f,
    0, // 0: (i32, i32) -> ()
    0x60,
    1,
    0x7e,
    0, // 1: (i64) -> ()
    0x60,
    0,
    0, // 2: () -> ()
    0x60,
    1,
    0x7f,
    1,
    0x7f, // 3: (i32) -> i32
  ])
  const imports = section(2, [
    ...uleb(4),
    ...str('cirku'),
    ...str('pin_mode'),
    0,
    0,
    ...str('cirku'),
    ...str('digital_write'),
    0,
    0,
    ...str('cirku'),
    ...str('sleep_us'),
    0,
    1,
    ...str('cirku'),
    ...str('digital_read'),
    0,
    3,
  ])
  const functions = section(3, [...uleb(2), 2, 2])
  const memory = section(5, [1, 0, 1])
  const exports = section(7, [
    ...uleb(3),
    ...str('memory'),
    2,
    0,
    ...str('cirku_setup'),
    0,
    4,
    ...str('cirku_loop'),
    0,
    5,
  ])
  const codes = section(10, [...uleb(2), ...code(setup), ...code(loop)])
  return new Uint8Array([
    0x00,
    0x61,
    0x73,
    0x6d,
    0x01,
    0x00,
    0x00,
    0x00,
    ...types,
    ...imports,
    ...functions,
    ...memory,
    ...exports,
    ...codes,
  ])
}
