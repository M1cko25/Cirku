import type { SimPacketRow } from '@/sim/simTypes'

/**
 * Formatting and filtering for the packet inspector (Network and Dashboard v1, section C).
 * Pure functions so the table component stays thin.
 */

export const PACKET_TYPES = ['MQTT', 'HTTP', 'TCP', 'UDP', 'WIFI'] as const
export type PacketType = (typeof PACKET_TYPES)[number]

/** Simulated send time as `mm:ss.mmm`. */
export function formatPacketTime(sentNs: bigint): string {
  const totalMs = sentNs > 0n ? Number(sentNs / 1_000_000n) : 0
  const minutes = Math.floor(totalMs / 60_000)
  const seconds = Math.floor((totalMs % 60_000) / 1000)
  const millis = totalMs % 1000
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`
}

/** Delivery delay in ms (`deliveredNs − sentNs`), or null for a failed / dropped packet. */
export function packetDelayMs(row: Pick<SimPacketRow, 'sentNs' | 'deliveredNs'>): number | null {
  if (row.deliveredNs === null) return null
  return Number(row.deliveredNs - row.sentNs) / 1e6
}

export function formatDelay(row: Pick<SimPacketRow, 'sentNs' | 'deliveredNs'>): string {
  const ms = packetDelayMs(row)
  if (ms === null) return '—'
  return ms >= 100 ? ms.toFixed(0) : ms.toFixed(1)
}

export function isFailedPacket(row: Pick<SimPacketRow, 'deliveredNs'>): boolean {
  return row.deliveredNs === null
}

/** The "topic or URL" column: MQTT topic, HTTP method + URL, else the summary. */
export function packetTarget(row: SimPacketRow): string {
  const d = row.detail
  if (d?.topic) return d.topic
  if (d?.url) return d.method ? `${d.method} ${d.url}` : d.url
  return row.summary
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toFixed(1)} KB`
}

/** Payload bytes as text; control bytes other than tab / newline show as `·`. */
export function payloadText(bytes: readonly number[]): string {
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes))
  } catch {
    text = String.fromCharCode(...bytes.map((b) => b & 0xff))
  }

  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '·')
}

/** Classic hex dump: offset, 16 bytes in hex, ASCII column. */
export function payloadHex(bytes: readonly number[]): string {
  const lines: string[] = []
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.slice(i, i + 16)
    const hex = chunk.map((b) => (b & 0xff).toString(16).padStart(2, '0')).join(' ')
    const ascii = chunk.map((b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('')
    lines.push(`${i.toString(16).padStart(4, '0')}  ${hex.padEnd(47)}  ${ascii}`)
  }
  return lines.join('\n')
}

export interface PacketFilter {
  /** Case-insensitive text matched against from, to, type, topic / URL and summary. */
  readonly query: string
  /** Types to show; an empty set shows every type. */
  readonly types: ReadonlySet<string>
  /** Only calls that went to the real internet (8.5). */
  readonly realOnly?: boolean
}

export function matchesPacketFilter(row: SimPacketRow, filter: PacketFilter): boolean {
  if (filter.types.size > 0 && !filter.types.has(row.type.toUpperCase())) return false
  if (filter.realOnly && !row.detail?.real) return false
  const q = filter.query.trim().toLowerCase()
  if (!q) return true
  return [row.from, row.to, row.type, packetTarget(row), row.summary].some((s) =>
    s.toLowerCase().includes(q),
  )
}

export function filterPackets(
  rows: readonly SimPacketRow[],
  filter: PacketFilter,
): readonly SimPacketRow[] {
  if (filter.types.size === 0 && !filter.query.trim() && !filter.realOnly) return rows
  return rows.filter((r) => matchesPacketFilter(r, filter))
}

/** The reason a real call failed, in the words the firmware's user sees (8.5). */
export function realErrorText(error: string, elapsedMs?: number): string {
  const e = error.toLowerCase()
  if (e.startsWith('dns')) return 'DNS: host not found'
  if (e.startsWith('timeout')) return `timeout after ${Math.round(elapsedMs ?? 0)} ms`
  if (e.startsWith('tls')) return 'TLS: certificate not trusted'
  if (e.startsWith('refused')) return 'connection refused'
  if (e.startsWith('blocked')) return 'blocked by you'
  if (e.startsWith('rate_limited')) return 'rate limited'
  if (e.startsWith('secret_missing')) return 'secret missing: fill it in under Network → Secrets'
  if (e === 'no_network') return 'no network (board is not on Wi-Fi)'
  if (e === 'bad_url') return 'bad URL'
  return error
}

const shellQuote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`

/**
 * `curl` command for an HTTP row. `{{NAME}}` secret placeholders stay as they are: the row never
 * held the real value, and nothing here substitutes one.
 */
export function copyAsCurl(row: SimPacketRow): string | null {
  const d = row.detail
  if (!d?.url) return null
  const parts = ['curl', '-X', d.method ?? 'GET', shellQuote(d.url)]
  for (const [name, value] of Object.entries(d.headers ?? {})) {
    parts.push('-H', shellQuote(`${name}: ${value}`))
  }
  if (d.payload && d.payload.length > 0) {
    parts.push('--data-raw', shellQuote(payloadText(d.payload)))
  }
  return parts.join(' ')
}
