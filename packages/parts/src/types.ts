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

export interface PartManifest {
  id: string
  name: string
  category: string
  fidelity: string
  description?: string
  info?: PartInfo
  properties?: Record<string, unknown>
  connectivity?: PartConnectivity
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
    return resolveBreadboardHoleNet(manifest.connectivity, pinId) !== null
  }
  return manifest.pins.some((p) => p.id === pinId)
}
