import type { SimStationState, SimTopicState } from '@/sim/simTypes'

/**
 * Part ids of boards with Wi-Fi, and of the wired Ethernet shield (NETWORK panel Devices list,
 * board inspector Network block).
 */
export const WIFI_BOARD_PART_IDS: readonly string[] = [
  'esp32_devkit_v1',
  'esp32_cam',
  'esp8266_nodemcu',
  'esp01',
  'pico_w',
  'pi4b',
  'pi5',
  'shield_ethernet',
]

export const WIFI_ROUTER_PART_ID = 'wifi_router'

/** The built-in broker's address (Network and Dashboard v1, section A). */
export const CIRKU_BROKER_URL = 'mqtt://broker.cirku.local:1883'

export function isWifiBoard(partId: string): boolean {
  return WIFI_BOARD_PART_IDS.includes(partId)
}

export type StationDot = 'connected' | 'connecting' | 'offline'

/** Status dot: connected green, connecting amber, anything else grey. */
export function stationDot(status: SimStationState['status'] | null | undefined): StationDot {
  if (status === 'connected') return 'connected'
  if (status === 'connecting') return 'connecting'
  return 'offline'
}

const STATUS_LABELS: Record<SimStationState['status'], string> = {
  idle: 'Offline',
  connecting: 'Connecting',
  connected: 'Connected',
  no_ap: 'No router found',
  wrong_password: 'Wrong password',
  connection_lost: 'Connection lost',
  disconnected: 'Disconnected',
}

export function stationStatusLabel(status: SimStationState['status'] | null | undefined): string {
  return status ? STATUS_LABELS[status] : 'Offline'
}

/** Signal strength as 0–4 bars from RSSI in dBm. */
export function signalBars(rssiDbm: number | null | undefined): number {
  if (rssiDbm === null || rssiDbm === undefined || !Number.isFinite(rssiDbm)) return 0
  if (rssiDbm >= -55) return 4
  if (rssiDbm >= -67) return 3
  if (rssiDbm >= -75) return 2
  if (rssiDbm >= -85) return 1
  return 0
}

export function formatDbm(rssiDbm: number | null | undefined): string {
  if (rssiDbm === null || rssiDbm === undefined || !Number.isFinite(rssiDbm)) return '—'
  return `${Math.round(rssiDbm)} dBm`
}

/** Simulated time as `mm:ss.d` (e.g. 00:12.4). */
export function formatNetTime(timeNs: bigint): string {
  const tenths = timeNs < 0n ? 0n : timeNs / 100_000_000n
  const totalSec = tenths / 10n
  const mm = totalSec / 60n
  const ss = totalSec % 60n
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}.${tenths % 10n}`
}

/** Simulated time as `mm:ss` (outage times). */
export function formatMmSs(timeNs: bigint): string {
  const totalSec = timeNs < 0n ? 0n : timeNs / 1_000_000_000n
  return `${String(totalSec / 60n).padStart(2, '0')}:${String(totalSec % 60n).padStart(2, '0')}`
}

/** Parse `mm:ss`, `m:ss` or plain seconds into seconds; null when invalid. */
export function parseMmSs(raw: string): number | null {
  const text = raw.trim()
  if (!text) return null
  const m = /^(\d+):([0-5]?\d(?:\.\d+)?)$/.exec(text)
  if (m) return Number(m[1]) * 60 + Number(m[2])
  if (/^\d+(\.\d+)?$/.test(text)) return Number(text)
  return null
}

export interface TopicTreeRow {
  /** Full path of this level (e.g. `home/kitchen`). */
  readonly path: string
  /** Last level name shown in the tree. */
  readonly name: string
  readonly depth: number
  /** Set when a message was published on exactly this path. */
  readonly topic: SimTopicState | null
}

/** Flattened topic tree grouped by `/` levels, sorted by path. */
export function buildTopicTree(topics: readonly SimTopicState[]): TopicTreeRow[] {
  const byPath = new Map<string, SimTopicState>()
  const paths = new Set<string>()
  for (const t of topics) {
    byPath.set(t.topic, t)
    const levels = t.topic.split('/')
    for (let i = 1; i <= levels.length; i++) paths.add(levels.slice(0, i).join('/'))
  }
  const sorted = [...paths].sort((a, b) => {
    const pa = a.split('/')
    const pb = b.split('/')
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
      if (pa[i] !== pb[i]) return pa[i]! < pb[i]! ? -1 : 1
    }
    return pa.length - pb.length
  })
  return sorted.map((path) => {
    const levels = path.split('/')
    return {
      path,
      name: levels[levels.length - 1] || '/',
      depth: levels.length - 1,
      topic: byPath.get(path) ?? null,
    }
  })
}
