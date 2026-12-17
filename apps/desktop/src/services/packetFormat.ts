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
  // eslint-disable-next-line no-control-regex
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
}

export function matchesPacketFilter(row: SimPacketRow, filter: PacketFilter): boolean {
  if (filter.types.size > 0 && !filter.types.has(row.type.toUpperCase())) return false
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
  if (filter.types.size === 0 && !filter.query.trim()) return rows
  return rows.filter((r) => matchesPacketFilter(r, filter))
}
