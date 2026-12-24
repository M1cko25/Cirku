import type { PartCameraSpec } from './camera'
import type { PartControl } from './sdk/controls'

export interface PartPin {
  id: string
  label: string
  type: string
  voltage?: number
  /**
   * Electrical direction. For `power` pins, `input` marks a supply input (load side, e.g. a
   * regulator IN+), so the net solver does not treat it as a voltage source.
   */
  direction?: string
  /**
   * Highest voltage the pin survives when that is above `voltage` (an RC522 on a 5 V Uno works in
   * practice): between the two the wiring check warns instead of blocking Run.
   */
  input_max_v?: number
}

export interface BreadboardRailConnectivity {
  readonly id: string
  readonly polarity: 'pos' | 'neg'
  readonly holes: number
  /**
   * Optional 1-based inclusive `[start, end]` split ranges along the rail.
   * When omitted, all holes `1..holes` share one continuous internal rail net.
   */
  readonly segments?: readonly (readonly [number, number])[]
}

export interface BreadboardConnectivity {
  readonly kind: 'breadboard'
  /** Number of terminal-strip columns (`1..columns`). */
  readonly columns: number
  /** Row letters tied together inside each column (e.g. `["abcde", "fghij"]`). */
  readonly rowGroups: readonly string[]
  /** Edge power rails (empty on mini breadboards such as `breadboard_170`). */
  readonly rails: readonly BreadboardRailConnectivity[]
}

export interface InternalGroupsConnectivity {
  readonly kind: 'groups'
  /** Lists of pin IDs permanently tied together inside the part. */
  readonly groups: readonly (readonly string[])[]
}

export type PartConnectivity = BreadboardConnectivity | InternalGroupsConnectivity

/** Datasheet-style reference of a part (pinout, truth table, notes); see `partInfoSchema`. */
export interface PartInfo {
  function: string
  package?: string
  pinout?: { pin: number; id: string; label: string }[]
  truthTable?: { headers: string[]; rows: (string | number)[][] }
  notes?: string[]
}

/**
 * How an expansion board (shield, HAT, base-board guest) mounts on a host (9.10, ADR-091).
 * `header` names the host header it plugs into; `headerPins` are its own pin ids that join the
 * host pin with the same id (`pinMap` renames the others: own pin id to host pin id).
 */

export interface PartMountSpec {
  header: string
  /** Logic voltage of this board in volts (default 5). */
  voltage?: number
  headerPins: string[]
  pinMap?: Record<string, string>
  /** The board has female headers on top that re-expose `headerPins` (a second board can stack). */
  passThrough?: boolean
  /** Own pin id to what this board uses it for; two boards using one host pin is a Problem. */
  uses?: Record<string, string>
  /** Own pin ids that another board may share (a bus such as I2C). */
  shares?: string[]
  /**
   * The board gets its power from the host while mounted (an ESP32 DevKit in a base board, 9.13):
   * its own supply pins (5V, 3V3) stop driving their nets, so it is unpowered when the host is.
   */
  hostPowered?: boolean
  /**
   * The board is joined to the header by a ribbon cable (the 40-pin GPIO breakout, 9.14): its pins
   * join the host pins but it does not sit on the host. It keeps its own position, is not snapped
   * and does not move with the host.
   */
  ribbon?: boolean
}

export interface PartManifest {
  id: string
  name: string
  category: string
  fidelity: string
  /** What the part does, in a sentence or two (website part pages, the assistant). */
  description?: string
  /** Where the simulated part differs from the real one, one sentence each (website part pages). */
  limits?: string[]
  info?: PartInfo
  properties?: Record<string, unknown>
  connectivity?: PartConnectivity
  /** Set on expansion boards: how they mount on a host. */
  mount?: PartMountSpec
  /** Set on camera modules (9.1): the sensor and where the lens sits and looks. */
  camera?: PartCameraSpec
  /** Hands-on controls of a user-built part (Custom Controls v1). */
  controls?: PartControl[]
  /** Behaviour identifier; `based_on:<part id>` on a copy of a library part. */
  behaviour?: string
  pins: PartPin[]
}

/**
 * Resolve a breadboard hole id (e.g. `a1`, `e17`, `bottom_neg_12`, `top_pos_50`) to its
 * internal conductive strip or rail identifier, or `null` if the hole does not exist on this board.
 */
export function resolveBreadboardHoleNet(
  connectivity: BreadboardConnectivity,
  pinId: string,
): string | null {
  // Terminal strip hole: single lowercase row letter + 1-based column number (e.g. a1..j63)
  const stripMatch = /^([a-z])(\d+)$/.exec(pinId)
  if (stripMatch) {
    const row = stripMatch[1]!
    const col = Number(stripMatch[2]!)
    if (!Number.isInteger(col) || col < 1 || col > connectivity.columns) {
      return null
    }
    const group = connectivity.rowGroups.find((g) => g.includes(row))
    if (!group) return null
    return `strip:${group}:${col}`
  }

  // Power rail hole: `<railId>_<1-based hole index>` (e.g. top_pos_1, bottom_neg_25)
  for (const rail of connectivity.rails) {
    const prefix = `${rail.id}_`
    if (!pinId.startsWith(prefix)) continue
    const indexStr = pinId.slice(prefix.length)
    if (!/^\d+$/.test(indexStr)) return null
    const index = Number(indexStr)
    if (!Number.isInteger(index) || index < 1 || index > rail.holes) {
      return null
    }
    if (rail.segments && rail.segments.length > 0) {
      const seg = rail.segments.find(([start, end]) => index >= start && index <= end)
      if (!seg) return null
      return `rail:${rail.id}:${seg[0]}-${seg[1]}`
    }
    return `rail:${rail.id}:1-${rail.holes}`
  }

  return null
}

/** Return true if `pinId` is a valid pin (or breadboard hole) on `manifest`. */
export function isValidPartPin(manifest: PartManifest, pinId: string): boolean {
  if (manifest.connectivity?.kind === 'breadboard') {
    // A shield with a mini breadboard also has its header pins next to the holes.
    return (
      resolveBreadboardHoleNet(manifest.connectivity, pinId) !== null ||
      manifest.pins.some((p) => p.id === pinId)
    )
  }
  return manifest.pins.some((p) => p.id === pinId)
}
