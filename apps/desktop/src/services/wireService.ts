import type { PartManifest } from '@cirku/parts'
import {
  findOccupancyViolations,
  getOccupiedPinKeys,
  isPinOccupied,
  makePinRefKey,
  WIRE_OCCUPIED_TOOLTIP,
} from '@cirku/project-api'
import type { PartInstance, PinRef, ProjectDocument, Wire } from '@cirku/project-format'
import { getEffectiveManifestCatalog } from '@/services/partsCatalog'
import {
  computeBreadboardContacts,
  isBreadboardPartId,
  type BreadboardPinContact,
} from '@cirku/scene'
import { makePinKey, solveCircuit } from '@cirku/sim-core'
import type { EditorProblem } from '@/types/layout'

export {
  findOccupancyViolations,
  getOccupiedPinKeys,
  isPinOccupied,
  makePinRefKey,
  WIRE_OCCUPIED_TOOLTIP,
}

export interface WireColorSwatch {
  readonly id: string
  readonly label: string
  readonly hex: string
}

/** Seven wire colour swatches specified in Wiring and Running v1. */
export const WIRE_COLOR_SWATCHES: readonly WireColorSwatch[] = [
  { id: 'red', label: 'Red', hex: '#e5484d' },
  { id: 'black', label: 'Black', hex: '#18181b' },
  { id: 'yellow', label: 'Yellow', hex: '#eab308' },
  { id: 'blue', label: 'Blue', hex: '#2563eb' },
  { id: 'green', label: 'Green', hex: '#16a34a' },
  { id: 'orange', label: 'Orange', hex: '#f97316' },
  { id: 'white', label: 'White', hex: '#f4f4f5' },
]

/** Common jumper colours after red/black (Jumper Wires v1): yellow, green, blue, white, orange, purple, grey, brown. */
export const SIGNAL_CYCLE_HEX = [
  '#eab308',
  '#16a34a',
  '#2563eb',
  '#f4f4f5',
  '#f97316',
  '#9333ea',
  '#71717a',
  '#92400e',
] as const

const POWER_PIN_RE = /^(5V|3V3|3\.3V|VCC|VIN|VDD|ICSP_5V|5V_\d+|.*_pos_\d+)$/i
const GND_PIN_RE = /^(GND|GND_\d+|ICSP_GND|VSS|.*_neg_\d+)$/i

function classifyPinRole(
  part: PartInstance | undefined,
  pinId: string,
  catalog: ReadonlyMap<string, PartManifest>,
): 'power' | 'gnd' | 'signal' {
  if (GND_PIN_RE.test(pinId)) return 'gnd'
  if (POWER_PIN_RE.test(pinId)) return 'power'
  const manifest = part ? catalog.get(part.partId) : undefined
  const pin = manifest?.pins.find((p) => p.id === pinId)
  if (pin?.type === 'gnd') return 'gnd'
  if (pin?.type === 'power') return 'power'
  return 'signal'
}

/**
 * Pick the default wire colour per Wiring and Running v1:
 * - Red for 5V/3V3/power pins or positive rails
 * - Black for GND pins or negative rails
 * - Otherwise cycles through the other eight common jumper colours
 */
export function pickAutoWireColor(options: {
  from: PinRef
  to?: PinRef
  parts: readonly PartInstance[]
  existingSignalWireCount: number
  catalog?: ReadonlyMap<string, PartManifest>
}): string {
  const catalog = options.catalog ?? getEffectiveManifestCatalog()
  const fromPart = options.parts.find((p) => p.id === options.from.partInstanceId)
  const toPart = options.to
    ? options.parts.find((p) => p.id === options.to!.partInstanceId)
    : undefined

  const fromRole = classifyPinRole(fromPart, options.from.pinId, catalog)
  const toRole = options.to ? classifyPinRole(toPart, options.to.pinId, catalog) : 'signal'

  if (fromRole === 'gnd' || toRole === 'gnd') return '#18181b'
  if (fromRole === 'power' || toRole === 'power') return '#e5484d'

  const idx = Math.abs(options.existingSignalWireCount) % SIGNAL_CYCLE_HEX.length
  return SIGNAL_CYCLE_HEX[idx]!
}

/** Count existing non-power/non-ground wires so signal wire colour cycling advances naturally. */
export function countSignalWires(wires: readonly Wire[]): number {
  return wires.filter(
    (w) => w.color.toLowerCase() !== '#e5484d' && w.color.toLowerCase() !== '#18181b',
  ).length
}

const PIN_TYPE_LABELS: Readonly<Record<string, string>> = {
  digital: 'Digital I/O',
  analog: 'Analog',
  power: 'Power',
  gnd: 'Ground',
  i2c: 'I2C',
  spi: 'SPI',
  uart: 'UART',
  passive: 'Passive',
  nc: 'No connect',
}

/** Format a compact pin reference like `"Uno 1 D13"` or `"Breadboard 1 e14"`. */
export function formatPinEndpointLabel(part: PartInstance | undefined, pinId: string): string {
  const partName = part?.name ?? 'Part'
  const custom = part?.pinLabels[pinId]
  return custom ? `${partName} ${pinId} (${custom})` : `${partName} ${pinId}`
}

/** Format the dark pin hover tooltip per Wiring and Running v1: `"Uno 1 D7 · Digital I/O · 5 V"`. */
export function formatPinHoverTooltip(
  part: PartInstance | undefined,
  pinId: string,
  catalog: ReadonlyMap<string, PartManifest> = getEffectiveManifestCatalog(),
): { title: string; detail: string } {
  if (!part) return { title: pinId, detail: '' }

  if (isBreadboardPartId(part.partId)) {
    const stripMatch = /^([a-j])(\d+)$/.exec(pinId)
    if (stripMatch) {
      const row = stripMatch[1]!
      const col = stripMatch[2]!
      const group = 'abcde'.includes(row) ? 'a–e' : 'f–j'
      return {
        title: `${part.name} ${pinId.toUpperCase()}`,
        detail: `Breadboard strip ${group}${col}`,
      }
    }
    const railMatch = /^(top|bottom)_(pos|neg)_(\d+)$/.exec(pinId)
    if (railMatch) {
      const side = railMatch[1] === 'top' ? 'Top' : 'Bottom'
      const pol = railMatch[2] === 'pos' ? '+ rail' : '− rail'
      return {
        title: `${part.name} ${side} ${pol} #${railMatch[3]}`,
        detail: 'Power rail',
      }
    }
    return { title: `${part.name} ${pinId}`, detail: 'Breadboard hole' }
  }

  const manifest = catalog.get(part.partId)
  const manifestPin = manifest?.pins.find((p) => p.id === pinId)
  const typeLabel = manifestPin ? (PIN_TYPE_LABELS[manifestPin.type] ?? manifestPin.type) : 'Pin'
  const parts: string[] = [typeLabel]
  if (typeof manifestPin?.voltage === 'number' && manifestPin.type !== 'gnd') {
    parts.push(`${manifestPin.voltage} V`)
  }
  const custom = part.pinLabels[pinId]
  if (custom) parts.push(custom)
  return {
    title: `${part.name} ${pinId}`,
    detail: parts.join(' · '),
  }
}

export interface WirePinInteractionState {
  readonly occupied: boolean
  readonly highlight: 'normal' | 'occupied'
  readonly tooltip: { readonly title: string; readonly detail: string }
}

/**
 * Evaluate wire-tool hover/click state for a pin or breadboard hole (shared by 3D & 2D views).
 * Occupied pins/holes (existing wire end OR part leg seated in the hole) are refused with a red
 * highlight and the canonical step 3.0 tooltip.
 */
export function getWirePinInteractionState(
  project: Pick<ProjectDocument, 'parts' | 'wires'>,
  pin: PinRef,
  catalog: ReadonlyMap<string, PartManifest> = getEffectiveManifestCatalog(),
): WirePinInteractionState {
  const part = project.parts.find((p) => p.id === pin.partInstanceId)
  const baseTooltip = formatPinHoverTooltip(part, pin.pinId, catalog)
  const occupied = isPinOccupied(project, pin)
  if (occupied) {
    return {
      occupied: true,
      highlight: 'occupied',
      tooltip: {
        title: baseTooltip.title,
        detail: WIRE_OCCUPIED_TOOLTIP,
      },
    }
  }
  return {
    occupied: false,
    highlight: 'normal',
    tooltip: baseTooltip,
  }
}

/**
 * Build Problems-panel warnings for any pin or breadboard hole that has multiple wire ends or
 * both a part leg and a wire (backwards compatibility for older `.cirku` projects, step 3.0).
 */
export function buildOccupancyProblems(
  project: Pick<ProjectDocument, 'parts' | 'wires'>,
): Omit<EditorProblem, 'source'>[] {
  return findOccupancyViolations(project).map((violation) => ({
    id: `wiring-occupancy:${violation.pin.partInstanceId}:${violation.pin.pinId}`,
    partInstanceId: violation.pin.partInstanceId,
    wireId: violation.wireIds[0],
    severity: 'warning' as const,
    message: violation.message,
  }))
}

/** Compute implicit breadboard contacts from current placed part transforms. */
export function getProjectBreadboardContacts(
  parts: readonly PartInstance[],
): BreadboardPinContact[] {
  return computeBreadboardContacts(
    parts.map((p) => ({
      id: p.id,
      partId: p.partId,
      position: p.transform.position,
      rotation: p.transform.rotation,
    })),
  )
}

type NetSolve = ReturnType<typeof solveCircuit>
let lastSolve: {
  parts: readonly PartInstance[]
  wires: readonly Wire[]
  catalog: ReadonlyMap<string, PartManifest>
  solved: NetSolve
} | null = null

/**
 * Solve the project's nets once per edit (7.12): the project is replaced, never mutated, so the
 * solve is reused while `parts`, `wires` and the catalog are the same objects. The Inspector, the
 * viewport, the 2D breadboard and the wire inspector all ask for it after every edit; without the
 * cache each one solved the whole circuit again.
 */
export function solveProjectNets(
  project: Pick<ProjectDocument, 'parts' | 'wires'>,
  catalog: ReadonlyMap<string, PartManifest> = getEffectiveManifestCatalog(),
): NetSolve {
  const hit = lastSolve
  if (
    hit &&
    hit.parts === project.parts &&
    hit.wires === project.wires &&
    hit.catalog === catalog
  ) {
    return hit.solved
  }
  const solved = solveCircuit({
    parts: project.parts,
    wires: project.wires,
    contacts: getProjectBreadboardContacts(project.parts),
    catalog,
  })
  lastSolve = { parts: project.parts, wires: project.wires, catalog, solved }
  return solved
}

export interface ProjectNetSummary {
  readonly id: string
  readonly name: string
  readonly color: string
  readonly pinCount: number
  readonly isOpen: boolean
  readonly pins: readonly PinRef[]
  readonly wireIds: readonly string[]
}

/**
 * Derive the inspector Nets list from the project's wires and breadboard contacts.
 * Counts non-breadboard component pins so a wire ending on an unused breadboard strip shows `"1 pin · open"`.
 */
export function buildProjectNetsSummary(
  project: Pick<ProjectDocument, 'parts' | 'wires'>,
  catalog: ReadonlyMap<string, PartManifest> = getEffectiveManifestCatalog(),
): ProjectNetSummary[] {
  if (project.wires.length === 0) return []

  const partById = new Map(project.parts.map((p) => [p.id, p]))
  const solved = solveProjectNets(project, catalog)

  const wiresByNetId = new Map<string, Wire[]>()
  for (const wire of project.wires) {
    const netId = solved.pinToNetId.get(makePinKey(wire.from.partInstanceId, wire.from.pinId))
    if (!netId) continue
    let list = wiresByNetId.get(netId)
    if (!list) {
      list = []
      wiresByNetId.set(netId, list)
    }
    list.push(wire)
  }

  const summaries: ProjectNetSummary[] = []
  for (const net of solved.nets) {
    const netWires = wiresByNetId.get(net.id) ?? []
    if (netWires.length === 0) continue

    // Named wire override takes precedence
    const explicitName = netWires.find((w) => w.netName && w.netName.trim())?.netName?.trim()

    // Non-breadboard pins for readable naming & accurate pin count
    const nonBbPins = net.pins.filter((ref) => {
      const part = partById.get(ref.partInstanceId)
      return part ? !isBreadboardPartId(part.partId) : true
    })

    let defaultName = net.id
    if (explicitName) {
      defaultName = explicitName
    } else {
      // Prefer power/GND, then board pin, then first non-breadboard pin
      const boardPin = nonBbPins.find((ref) => {
        const part = partById.get(ref.partInstanceId)
        return part && catalog.get(part.partId)?.category === 'boards'
      })
      const gndPin = nonBbPins.find((ref) => GND_PIN_RE.test(ref.pinId))
      const powerPin = nonBbPins.find((ref) => POWER_PIN_RE.test(ref.pinId))
      if (gndPin) defaultName = 'GND'
      else if (powerPin) defaultName = powerPin.pinId.replace(/_\d+$/, '')
      else if (boardPin) defaultName = boardPin.pinId
      else if (nonBbPins[0]) {
        const p = partById.get(nonBbPins[0].partInstanceId)
        defaultName = p ? `${p.name} ${nonBbPins[0].pinId}` : nonBbPins[0].pinId
      } else if (net.pins[0]) {
        defaultName = net.pins[0].pinId.toUpperCase()
      }
    }

    const pinCount = nonBbPins.length > 0 ? nonBbPins.length : net.pins.length
    const color = netWires[0]?.color ?? '#eab308'

    summaries.push({
      id: net.id,
      name: defaultName,
      color,
      pinCount,
      isOpen: pinCount <= 1,
      pins: net.pins,
      wireIds: netWires.map((w) => w.id),
    })
  }

  return summaries
}
