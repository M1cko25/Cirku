/**
 * Byte-level MQTT 3.1.1 and HTTP/1.1 for sketches that talk raw TCP through an Ethernet shield
 * (9.12, ADR-092). The simulated network carries structured messages (`MqttPacket`, `HttpRequest`,
 * `HttpResponse`: ADR-042), so the shield's network side turns the bytes `PubSubClient` and
 * `EthernetClient` write into those messages and back.
 */
import type { HttpRequest, HttpResponse, MqttPacket, MqttQos } from '@cirku/sim-core'

const enc = new TextEncoder()
const dec = new TextDecoder()

// ------------------------------------------------------------------------------------- MQTT

function remainingLength(n: number): number[] {
  const out: number[] = []
  do {
    let d = n % 128
    n = Math.floor(n / 128)
    if (n > 0) d |= 0x80
    out.push(d)
  } while (n > 0)
  return out
}

function utf8(s: string): number[] {
  const b = enc.encode(s)
  return [(b.length >> 8) & 0xff, b.length & 0xff, ...b]
}

/** MQTT 3.1.1 bytes of the packets a broker sends to a client (and a few more, for tests). */
export function encodeMqttPacket(p: MqttPacket): Uint8Array {
  const frame = (first: number, body: number[]) =>
    Uint8Array.from([first, ...remainingLength(body.length), ...body])
  switch (p.type) {
    case 'CONNACK':
      return frame(0x20, [p.sessionPresent ? 1 : 0, p.returnCode])
    case 'PUBLISH': {
      const body = [...utf8(p.topic)]
      if (p.qos > 0) body.push(((p.packetId ?? 0) >> 8) & 0xff, (p.packetId ?? 0) & 0xff)
      body.push(...p.payload)
      return frame(0x30 | (p.dup ? 8 : 0) | (p.qos << 1) | (p.retain ? 1 : 0), body)
    }
    case 'PUBACK':
      return frame(0x40, [(p.packetId >> 8) & 0xff, p.packetId & 0xff])
    case 'SUBACK':
      return frame(0x90, [(p.packetId >> 8) & 0xff, p.packetId & 0xff, ...p.granted])
    case 'UNSUBACK':
      return frame(0xb0, [(p.packetId >> 8) & 0xff, p.packetId & 0xff])
    case 'PINGRESP':
      return frame(0xd0, [])
    case 'PINGREQ':
      return frame(0xc0, [])
    case 'DISCONNECT':
      return frame(0xe0, [])
    case 'CONNECT': {
      let flags = p.cleanSession ? 0x02 : 0
      const payload = [...utf8(p.clientId)]
      if (p.will) {
        flags |= 0x04 | (p.will.qos << 3) | (p.will.retain ? 0x20 : 0)
        payload.push(
          ...utf8(p.will.topic),
          (p.will.payload.length >> 8) & 0xff,
          p.will.payload.length & 0xff,
          ...p.will.payload,
        )
      }
      if (p.username !== undefined) {
        flags |= 0x80
        payload.push(...utf8(p.username))
      }
      if (p.password !== undefined) {
        flags |= 0x40
        payload.push(...utf8(p.password))
      }
      return frame(0x10, [
        ...utf8('MQTT'),
        4,
        flags,
        (p.keepAliveS >> 8) & 0xff,
        p.keepAliveS & 0xff,
        ...payload,
      ])
    }
    case 'SUBSCRIBE': {
      const body = [(p.packetId >> 8) & 0xff, p.packetId & 0xff]
      for (const f of p.filters) body.push(...utf8(f.filter), f.qos)
      return frame(0x82, body)
    }
    case 'UNSUBSCRIBE': {
      const body = [(p.packetId >> 8) & 0xff, p.packetId & 0xff]
      for (const f of p.filters) body.push(...utf8(f))
      return frame(0xa2, body)
    }
  }
}

function parseMqtt(first: number, body: Uint8Array): MqttPacket | null {
  const type = first >> 4
  const u16 = (at: number) => (body[at]! << 8) | body[at + 1]!
  const str = (at: number): [string, number] => {
    const len = u16(at)
    return [dec.decode(body.subarray(at + 2, at + 2 + len)), at + 2 + len]
  }
  const qosOf = (n: number): MqttQos => (n >= 1 ? 1 : 0)
  switch (type) {
    case 1: {
      const [, afterName] = str(0)
      const flags = body[afterName + 1]!
      const keepAliveS = u16(afterName + 2)
      let at = afterName + 4
      const [clientId, afterId] = str(at)
      at = afterId
      let will: { topic: string; payload: Uint8Array; qos: MqttQos; retain: boolean } | undefined
      if (flags & 0x04) {
        let topic: string
        ;[topic, at] = str(at)
        const len = u16(at)
        will = {
          topic,
          payload: body.slice(at + 2, at + 2 + len),
          qos: qosOf((flags >> 3) & 3),
          retain: (flags & 0x20) !== 0,
        }
        at += 2 + len
      }
      let username: string | undefined
      let password: string | undefined
      if (flags & 0x80) [username, at] = str(at)
      if (flags & 0x40) [password, at] = str(at)
      return {
        type: 'CONNECT',
        clientId,
        cleanSession: (flags & 0x02) !== 0,
        keepAliveS,
        username,
        password,
        will,
      }
    }
    case 3: {
      const qos = qosOf((first >> 1) & 3)
      const [topic, after] = str(0)
      let at = after
      let packetId: number | undefined
      if (qos > 0) {
        packetId = u16(at)
        at += 2
      }
      return {
        type: 'PUBLISH',
        topic,
        payload: body.slice(at),
        qos,
        retain: (first & 1) !== 0,
        packetId,
        dup: (first & 8) !== 0,
      }
    }
    case 4:
      return { type: 'PUBACK', packetId: u16(0) }
    case 8: {
      const packetId = u16(0)
      const filters: { filter: string; qos: MqttQos }[] = []
      let at = 2
      while (at < body.length) {
        const [filter, next] = str(at)
        filters.push({ filter, qos: qosOf(body[next]!) })
        at = next + 1
      }
      return { type: 'SUBSCRIBE', packetId, filters }
    }
    case 10: {
      const packetId = u16(0)
      const filters: string[] = []
      let at = 2
      while (at < body.length) {
        const [filter, next] = str(at)
        filters.push(filter)
        at = next
      }
      return { type: 'UNSUBSCRIBE', packetId, filters }
    }
    case 12:
      return { type: 'PINGREQ' }
    case 13:
      return { type: 'PINGRESP' }
    case 14:
      return { type: 'DISCONNECT' }
    default:
      return null
  }
}

/** Cuts a TCP byte stream into MQTT packets (a packet may arrive in several pieces). */
export class MqttStreamDecoder {
  #buf: number[] = []

  push(bytes: Uint8Array): MqttPacket[] {
    for (const b of bytes) this.#buf.push(b)
    const out: MqttPacket[] = []
    for (;;) {
      if (this.#buf.length < 2) return out
      let len = 0
      let mult = 1
      let at = 1
      let more = true
      while (more) {
        if (at >= this.#buf.length) return out
        const d = this.#buf[at++]!
        len += (d & 0x7f) * mult
        mult *= 128
        more = (d & 0x80) !== 0
        if (mult > 128 ** 4) {
          this.#buf = []
          return out
        }
      }
      if (this.#buf.length < at + len) return out
      const first = this.#buf[0]!
      const body = Uint8Array.from(this.#buf.slice(at, at + len))
      this.#buf = this.#buf.slice(at + len)
      try {
        const p = parseMqtt(first, body)
        if (p) out.push(p)
      } catch {
        // A malformed packet is dropped like a broker would drop the connection; keep going.
      }
    }
  }
}

// ------------------------------------------------------------------------------------- HTTP

const STATUS_TEXT: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  204: 'No Content',
  400: 'Bad Request',
  404: 'Not Found',
  500: 'Internal Server Error',
}

export function encodeHttpRequest(r: HttpRequest): Uint8Array {
  const body = enc.encode(r.body)
  let text = `${r.method} ${r.path} HTTP/1.1\r\nHost: ${r.host}\r\n`
  for (const [k, v] of Object.entries(r.headers)) text += `${k}: ${v}\r\n`
  if (body.length) text += `Content-Length: ${body.length}\r\n`
  text += '\r\n'
  return Uint8Array.from([...enc.encode(text), ...body])
}

export function encodeHttpResponse(r: HttpResponse): Uint8Array {
  const body = enc.encode(r.body)
  let text = `HTTP/1.1 ${r.status} ${STATUS_TEXT[r.status] ?? ''}\r\n`
  for (const [k, v] of Object.entries(r.headers)) text += `${k}: ${v}\r\n`
  text += `Content-Length: ${body.length}\r\nConnection: close\r\n\r\n`
  return Uint8Array.from([...enc.encode(text), ...body])
}

export interface ParsedHttp {
  readonly startLine: string
  readonly headers: Record<string, string>
  readonly body: string
}

/**
 * Collects the bytes of one HTTP message. `message()` returns it once the head and the declared
 * body are in; `finish()` returns what there is when the sender closed instead (no Content-Length).
 */
export class HttpMessageParser {
  #bytes: number[] = []

  push(data: Uint8Array): void {
    for (const b of data) this.#bytes.push(b)
  }

  get size(): number {
    return this.#bytes.length
  }

  #split(): { head: string; bodyStart: number } | null {
    const b = this.#bytes
    for (let i = 3; i < b.length; i++) {
      if (b[i - 3] === 13 && b[i - 2] === 10 && b[i - 1] === 13 && b[i] === 10) {
        return { head: dec.decode(Uint8Array.from(b.slice(0, i - 3))), bodyStart: i + 1 }
      }
    }
    return null
  }

  #parse(head: string, bodyStart: number, take: number | null): ParsedHttp {
    const lines = head.split('\r\n')
    const headers: Record<string, string> = {}
    for (const line of lines.slice(1)) {
      const c = line.indexOf(':')
      if (c > 0) headers[line.slice(0, c).trim()] = line.slice(c + 1).trim()
    }
    const bodyBytes = Uint8Array.from(
      this.#bytes.slice(bodyStart, take === null ? undefined : bodyStart + take),
    )
    return { startLine: lines[0] ?? '', headers, body: dec.decode(bodyBytes) }
  }

  #contentLength(head: string): number | null {
    const m = /^content-length:\s*(\d+)/im.exec(head)
    return m ? Number(m[1]) : null
  }

  message(): ParsedHttp | null {
    const s = this.#split()
    if (!s) return null
    const len = this.#contentLength(s.head)
    const isRequest = !/^HTTP\//.test(s.head)
    if (len === null) return isRequest ? this.#parse(s.head, s.bodyStart, 0) : null
    if (this.#bytes.length - s.bodyStart < len) return null
    return this.#parse(s.head, s.bodyStart, len)
  }

  finish(): ParsedHttp | null {
    const s = this.#split()
    return s ? this.#parse(s.head, s.bodyStart, null) : null
  }

  reset(): void {
    this.#bytes = []
  }
}

export function toHttpRequest(p: ParsedHttp): HttpRequest | null {
  const m = /^(\S+)\s+(\S+)\s+HTTP\/1\.[01]$/.exec(p.startLine)
  if (!m) return null
  const headers: Record<string, string> = {}
  let host = ''
  for (const [k, v] of Object.entries(p.headers)) {
    const lower = k.toLowerCase()
    if (lower === 'host') host = v
    else if (lower !== 'content-length' && lower !== 'connection') headers[k] = v
  }
  return { method: m[1]!.toUpperCase(), path: m[2]!, host, headers, body: p.body }
}

export function toHttpResponse(p: ParsedHttp): HttpResponse | null {
  const m = /^HTTP\/1\.[01]\s+(\d{3})/.exec(p.startLine)
  if (!m) return null
  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(p.headers)) {
    const lower = k.toLowerCase()
    if (lower !== 'content-length' && lower !== 'connection') headers[k] = v
  }
  return { status: Number(m[1]), headers, body: p.body }
}
