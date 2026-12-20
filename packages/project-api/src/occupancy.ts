import { computeBreadboardContacts, isBreadboardPartId, isSocketPin } from '@cirku/parts/breadboard'
import type { PinRef, ProjectDocument } from '@cirku/project-format'

/** Canonical tooltip shown when the wire tool hovers an occupied pin or breadboard hole (step 3.0). */
export const WIRE_OCCUPIED_TOOLTIP = 'Already connected — use another hole in this row'

export type PinOccupant =
  | {
      readonly kind: 'wire'
      readonly wireId: string
      readonly end: 'from' | 'to'
    }
  | {
      readonly kind: 'part_leg'
      /** Part occupying this breadboard hole (or breadboard holding this part leg). */
      readonly counterpart: PinRef
      /** True when this entry represents a part leg sitting inside a breadboard hole. */
      readonly legInHole: boolean
    }

export interface OccupancyViolation {
  readonly pin: PinRef
  readonly partName: string
  readonly isBreadboardHole: boolean
  readonly occupants: readonly PinOccupant[]
  readonly wireIds: readonly string[]
  readonly message: string
}

export function makePinRefKey(pin: PinRef): string {
  return `${pin.partInstanceId}:${pin.pinId}`
}

function addOccupant(map: Map<string, PinOccupant[]>, key: string, occupant: PinOccupant): void {
  let list = map.get(key)
  if (!list) {
    list = []
    map.set(key, list)
  }
  list.push(occupant)
}

/**
 * Map every occupied `"partInstanceId:pinId"` to the wire ends and/or breadboard part-leg
 * contacts currently using that pin or breadboard hole.
 *
 * Rules (step 3.0):
 * - Every wire endpoint occupies its `from` and `to` pin/hole.
 * - Every through-hole part leg plugged into a breadboard hole occupies that breadboard hole
 *   (and marks the seated part leg itself as occupied so a wire cannot bypass the hole).
 */
export function getPinOccupancyMap(
  project: Pick<ProjectDocument, 'parts' | 'wires'>,
): Map<string, PinOccupant[]> {
  const map = new Map<string, PinOccupant[]>()

  for (const wire of project.wires) {
    addOccupant(map, makePinRefKey(wire.from), { kind: 'wire', wireId: wire.id, end: 'from' })
    addOccupant(map, makePinRefKey(wire.to), { kind: 'wire', wireId: wire.id, end: 'to' })
  }

  const contacts = computeBreadboardContacts(
    project.parts.map((p) => ({
      id: p.id,
      partId: p.partId,
      position: p.transform.position,
      rotation: p.transform.rotation,
    })),
  )

  for (const contact of contacts) {
    // The breadboard hole is occupied by the component's leg.
    addOccupant(map, makePinRefKey(contact.to), {
      kind: 'part_leg',
      counterpart: contact.from,
      legInHole: true,
    })
    // The component's leg is seated inside the breadboard hole.
    addOccupant(map, makePinRefKey(contact.from), {
      kind: 'part_leg',
      counterpart: contact.to,
      legInHole: false,
    })
  }

  return map
}

/** Return true if a pin or breadboard hole already has a wire end or a part leg in it. */
export function isPinOccupied(
  project: Pick<ProjectDocument, 'parts' | 'wires'>,
  pin: PinRef,
  occupancyMap?: ReadonlyMap<string, readonly PinOccupant[]>,
): boolean {
  const map = occupancyMap ?? getPinOccupancyMap(project)
  return (map.get(makePinRefKey(pin))?.length ?? 0) > 0
}

/** Return the set of all `"partInstanceId:pinId"` keys currently occupied by a wire or part leg. */
export function getOccupiedPinKeys(project: Pick<ProjectDocument, 'parts' | 'wires'>): Set<string> {
  const map = getPinOccupancyMap(project)
  const keys = new Set<string>()
  for (const [key, occupants] of map) {
    if (occupants.length > 0) keys.add(key)
  }
  return keys
}

/**
 * Inspect a project (including legacy `.cirku` files) for pins or breadboard holes that have
 * more than one wire end, or both a part leg and a wire end in the same hole.
 */
export function findOccupancyViolations(
  project: Pick<ProjectDocument, 'parts' | 'wires'>,
): OccupancyViolation[] {
  const map = getPinOccupancyMap(project)
  const partById = new Map(project.parts.map((p) => [p.id, p]))
  const violations: OccupancyViolation[] = []

  const sortedKeys = [...map.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  for (const key of sortedKeys) {
    const occupants = map.get(key)
    if (!occupants || occupants.length <= 1) continue

    const sep = key.indexOf(':')
    if (sep <= 0) continue
    const partInstanceId = key.slice(0, sep)
    const pinId = key.slice(sep + 1)
    const part = partById.get(partInstanceId)
    const partName = part?.name ?? partInstanceId
    const isBb = part ? isBreadboardPartId(part.partId) : false

    const wireOccupants = occupants.filter((o) => o.kind === 'wire')
    const legOccupants = occupants.filter((o) => o.kind === 'part_leg')
    const wireIds = [...new Set(wireOccupants.map((o) => o.wireId))]

    const isSocket = part ? isSocketPin(part.partId, pinId) : false

    let message: string
    if (isSocket && legOccupants.length > 0) {
      message =
        wireOccupants.length > 0
          ? `${partName} socket ${pinId} has both a part leg and a wire — a header socket takes one.`
          : `${partName} socket ${pinId} has ${legOccupants.length} part legs plugged into it.`
    } else if (isBb && legOccupants.length > 0 && wireOccupants.length > 0) {
      message = `${partName} hole ${pinId} has both a part leg and a wire — use another hole in this row.`
    } else if (isBb && wireOccupants.length > 1) {
      message = `${partName} hole ${pinId} has ${wireOccupants.length} wire ends connected — use another hole in this row.`
    } else if (isBb && legOccupants.length > 1) {
      message = `${partName} hole ${pinId} has ${legOccupants.length} part legs plugged into the same hole.`
    } else if (!isBb && legOccupants.length > 0 && wireOccupants.length > 0) {
      message = `${partName} pin ${pinId} is plugged into a hole and also has a wire — use another hole in this row.`
    } else {
      message = `${partName} pin ${pinId} has ${wireOccupants.length} wire ends connected — only one wire end is allowed per pin.`
    }

    violations.push({
      pin: { partInstanceId, pinId },
      partName,
      isBreadboardHole: isBb,
      occupants,
      wireIds,
      message,
    })
  }

  return violations
}
