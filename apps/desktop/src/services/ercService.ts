import { partCatalog } from '@cirku/parts'
import type { PartManifest, PartPin } from '@cirku/parts/types'
import type { PartInstance, PinRef, Wire } from '@cirku/project-format'
import {
  BENCH_SUPPLY_POSITIVE_PIN,
  isBenchSupplyManifest,
  isPowerSourcePin,
  makePinKey,
  resolveBenchSupplySettings,
  solveCircuit,
  type BenchSupplySettings,
  type CircuitDiagnostic,
  type NetSolverResult,
  type PinDriveInput,
} from '@cirku/sim-core'
import { getProjectBreadboardContacts } from '@/services/wireService'
import type { EditorProblem } from '@/types/layout'

export interface ErcEvaluation {
  readonly problems: readonly EditorProblem[]
  readonly blockingErrors: readonly EditorProblem[]
  readonly result: NetSolverResult
}

function findManifestPin(manifest: PartManifest | undefined, pinId: string): PartPin | undefined {
  return manifest?.pins.find((p) => p.id === pinId)
}

function formatShortMessage(
  diag: CircuitDiagnostic,
  partById: ReadonlyMap<string, PartInstance>,
): string {
  const highPin = diag.pins.find((ref) => {
    const part = partById.get(ref.partInstanceId)
    const pin = findManifestPin(part ? partCatalog.get(part.partId) : undefined, ref.pinId)
    return pin?.type === 'power'
  })
  const lowPin = diag.pins.find((ref) => {
    const part = partById.get(ref.partInstanceId)
    const pin = findManifestPin(part ? partCatalog.get(part.partId) : undefined, ref.pinId)
    return pin?.type === 'gnd'
  })
  if (highPin && lowPin) {
    const highPart = partById.get(highPin.partInstanceId)
    const lowPart = partById.get(lowPin.partInstanceId)
    const highLabel =
      findManifestPin(highPart ? partCatalog.get(highPart.partId) : undefined, highPin.pinId)
        ?.label ?? highPin.pinId
    const lowLabel =
      findManifestPin(lowPart ? partCatalog.get(lowPart.partId) : undefined, lowPin.pinId)?.label ??
      lowPin.pinId
    return `Short between ${highLabel} and ${lowLabel}`
  }
  return diag.message
}

function findWireOnNet(netPinKeys: ReadonlySet<string>, wires: readonly Wire[]): Wire | undefined {
  return wires.find(
    (w) =>
      netPinKeys.has(makePinKey(w.from.partInstanceId, w.from.pinId)) ||
      netPinKeys.has(makePinKey(w.to.partInstanceId, w.to.pinId)),
  )
}

function benchSupplyOutputVoltage(
  part: PartInstance,
  manifest: PartManifest | undefined,
  live: Partial<BenchSupplySettings> | undefined,
): number {
  const settings = resolveBenchSupplySettings(part, manifest, live)
  return settings.outputOn ? settings.vSet : 0
}

function isBlockingCode(code: CircuitDiagnostic['code']): boolean {
  return (
    code === 'short_vcc_gnd' ||
    code === 'driver_conflict' ||
    code === 'voltage_conflict' ||
    code === 'overvoltage_pin' ||
    code === 'ic_output_short'
  )
}

/**
 * Evaluate Electrical Rule Checks (ERC v1) for the current circuit.
 *
 * Per `Wiring and Running v1.md`:
 * - Shorts (`short_vcc_gnd`, `voltage_conflict`, `driver_conflict`) and overvoltage
 *   (`5 V wired into a 3.3 V pin`) are errors that block Run.
 * - Missing LED series resistor (`LED 1 has no resistor in series`) and LED overcurrent
 *   are warnings that appear in Problems without blocking Run.
 */
export function evaluateCircuitErc(
  parts: readonly PartInstance[],
  wires: readonly Wire[],
  options?: {
    readonly pinDrivers?: readonly PinDriveInput[]
    readonly pressedButtons?: ReadonlySet<string>
    readonly potRatios?: Readonly<Record<string, number>>
    readonly benchSupplies?: Readonly<Record<string, Partial<BenchSupplySettings>>>
  },
): ErcEvaluation {
  const contacts = getProjectBreadboardContacts(parts)
  const result = solveCircuit({
    parts,
    wires,
    contacts,
    catalog: partCatalog,
    pinDrivers: options?.pinDrivers,
    pressedButtons: options?.pressedButtons,
    potRatios: options?.potRatios,
    benchSupplies: options?.benchSupplies,
  })

  const partById = new Map<string, PartInstance>(parts.map((p) => [p.id, p]))
  const problems: EditorProblem[] = []
  const blockingErrors: EditorProblem[] = []
  const reportedLedIds = new Set<string>()
  const reportedOvervoltageKeys = new Set<string>()

  const pushProblem = (problem: EditorProblem, blocking: boolean) => {
    problems.push(problem)
    if (blocking) {
      blockingErrors.push(problem)
    }
  }

  for (let i = 0; i < result.diagnostics.length; i++) {
    const diag = result.diagnostics[i]!
    const net = diag.netId ? result.netById.get(diag.netId) : undefined
    const netPinKeys = new Set<string>(
      net ? net.pins.map((p) => makePinKey(p.partInstanceId, p.pinId)) : [],
    )
    const relatedWire = netPinKeys.size > 0 ? findWireOnNet(netPinKeys, wires) : undefined
    const partInstanceId = diag.partInstanceId ?? diag.pins[0]?.partInstanceId

    if (diag.code === 'led_no_resistor') {
      const part = partInstanceId ? partById.get(partInstanceId) : undefined
      if (partInstanceId) reportedLedIds.add(partInstanceId)
      pushProblem(
        {
          id: `erc:led_no_resistor:${partInstanceId ?? i}`,
          source: 'erc',
          severity: 'warning',
          partInstanceId,
          wireId: relatedWire?.id,
          message: part ? `${part.name} has no resistor in series` : diag.message,
        },
        false,
      )
      continue
    }

    if (diag.code === 'led_overcurrent') {
      if (partInstanceId) reportedLedIds.add(partInstanceId)
      pushProblem(
        {
          id: `erc:led_overcurrent:${partInstanceId ?? i}`,
          source: 'erc',
          severity: 'warning',
          partInstanceId,
          wireId: relatedWire?.id,
          message: diag.message,
        },
        false,
      )
      continue
    }

    if (diag.code === 'overvoltage_pin') {
      const targetPin = diag.pins[0]
      if (targetPin) {
        reportedOvervoltageKeys.add(makePinKey(targetPin.partInstanceId, targetPin.pinId))
      }
      pushProblem(
        {
          id: `erc:overvoltage:${targetPin ? makePinKey(targetPin.partInstanceId, targetPin.pinId) : i}`,
          source: 'erc',
          severity: 'error',
          partInstanceId,
          wireId: relatedWire?.id,
          message: diag.message,
        },
        true,
      )
      continue
    }

    const blocking = isBlockingCode(diag.code)
    const message =
      diag.code === 'short_vcc_gnd' ? formatShortMessage(diag, partById) : diag.message
    pushProblem(
      {
        id: `erc:${diag.code}:${diag.netId ?? partInstanceId ?? i}`,
        source: 'erc',
        severity: blocking ? 'error' : 'warning',
        partInstanceId,
        wireId: relatedWire?.id,
        message,
      },
      blocking,
    )
  }

  // A module's output can't swing above its own supply: a 5 V-rated sensor run from 3.3 V
  // outputs at most 3.3 V. Null = the part has no supply input pin (boards, batteries).
  const supplyCache = new Map<string, number | null>()
  const moduleSupplyVoltage = (part: PartInstance, manifest: PartManifest): number | null => {
    const cached = supplyCache.get(part.id)
    if (cached !== undefined) return cached
    const inputs = manifest.pins.filter((p) => p.type === 'power' && !isPowerSourcePin(manifest, p))
    let supply: number | null = null
    if (inputs.length > 0 && !manifest.pins.some((p) => isPowerSourcePin(manifest, p))) {
      supply = 0
      for (const pin of inputs) {
        const net = result.getPinNet(part.id, pin.id)
        const v = net && net.level !== 'floating' && net.voltage !== null ? net.voltage : 0
        if (v > supply) supply = v
      }
    }
    supplyCache.set(part.id, supply)
    return supply
  }

  // Static check 1: catch 5V board GPIO wired directly to a 3.3V pin before Run
  const overvoltageNotedParts = new Set<string>()
  for (const net of result.nets) {
    let maxCapableVoltage = 0
    for (const ref of net.pins) {
      const part = partById.get(ref.partInstanceId)
      const manifest = part ? partCatalog.get(part.partId) : undefined
      const pin = findManifestPin(manifest, ref.pinId)
      if (!pin || pin.type === 'gnd') continue
      // An input (e.g. a relay module's IN) is rated for its voltage but never drives it.
      if (pin.direction === 'input') continue
      // A bench supply can output anything up to its maximum: use its set voltage instead.
      let capable =
        part && ref.pinId === BENCH_SUPPLY_POSITIVE_PIN && isBenchSupplyManifest(manifest)
          ? benchSupplyOutputVoltage(part, manifest, options?.benchSupplies?.[part.id])
          : pin.voltage
      if (part && manifest && pin.type !== 'power' && typeof capable === 'number') {
        const supply = moduleSupplyVoltage(part, manifest)
        if (supply !== null) capable = Math.min(capable, supply)
      }
      if (typeof capable === 'number' && capable > maxCapableVoltage) {
        maxCapableVoltage = capable
      }
    }
    if (maxCapableVoltage <= 0) continue

    const netPinKeys = new Set(net.pins.map((p) => makePinKey(p.partInstanceId, p.pinId)))
    const relatedWire = findWireOnNet(netPinKeys, wires)

    for (const ref of net.pins) {
      const key = makePinKey(ref.partInstanceId, ref.pinId)
      if (reportedOvervoltageKeys.has(key)) continue
      const part = partById.get(ref.partInstanceId)
      const manifest = part ? partCatalog.get(part.partId) : undefined
      const pin = findManifestPin(manifest, ref.pinId)
      if (!part || !pin || pin.type === 'power' || pin.type === 'gnd') continue
      if (typeof pin.voltage === 'number' && maxCapableVoltage > pin.voltage + 0.35) {
        reportedOvervoltageKeys.add(key)
        if (pin.input_max_v !== undefined && maxCapableVoltage <= pin.input_max_v) {
          // A 3.3 V output read by a 5 V board (PIR OUT on an Uno) is how the module is used.
          if (pin.direction === 'output') continue
          // One note per part: all its signal pins are on the same board.
          if (overvoltageNotedParts.has(part.id)) continue
          overvoltageNotedParts.add(part.id)
          pushProblem(
            {
              id: `erc:above_rating:${part.id}`,
              source: 'erc',
              severity: 'warning',
              partInstanceId: part.id,
              wireId: relatedWire?.id,
              message: `${part.name} is a ${pin.voltage} V module on ${maxCapableVoltage} V pins. It usually works; a level shifter is safer.`,
            },
            false,
          )
          continue
        }
        pushProblem(
          {
            id: `erc:overvoltage:${key}`,
            source: 'erc',
            severity: 'error',
            partInstanceId: part.id,
            wireId: relatedWire?.id,
            message: `${maxCapableVoltage} V wired into a ${pin.voltage} V pin (${part.name} ${ref.pinId})`,
          },
          true,
        )
      }
    }
  }

  // Static check 2: catch LEDs wired directly from an MCU GPIO pin to GND/VCC without a series resistor
  for (const part of parts) {
    if (reportedLedIds.has(part.id)) continue
    if (part.partId !== 'led_5mm' && part.partId !== 'led_3mm') continue

    const anodeNet = result.getPinNet(part.id, 'anode')
    const cathodeNet = result.getPinNet(part.id, 'cathode')
    if (!anodeNet || !cathodeNet || anodeNet.id === cathodeNet.id) continue

    const hasDirectGnd = (pins: readonly PinRef[]): boolean =>
      pins.some((ref) => {
        const p = partById.get(ref.partInstanceId)
        const pin = findManifestPin(p ? partCatalog.get(p.partId) : undefined, ref.pinId)
        return pin?.type === 'gnd'
      })

    const hasDirectSource = (pins: readonly PinRef[]): boolean =>
      pins.some((ref) => {
        if (ref.partInstanceId === part.id) return false
        const p = partById.get(ref.partInstanceId)
        const manifest = p ? partCatalog.get(p.partId) : undefined
        const pin = findManifestPin(manifest, ref.pinId)
        if (!pin) return false
        return (
          pin.type === 'power' ||
          pin.type === 'digital' ||
          pin.type === 'pwm' ||
          pin.type === 'analog'
        )
      })

    if (
      (hasDirectSource(anodeNet.pins) && hasDirectGnd(cathodeNet.pins)) ||
      (hasDirectSource(anodeNet.pins) && hasDirectSource(cathodeNet.pins))
    ) {
      // Only warn when no resistor touches either LED pin (i.e. both sides are directly tied to source & sink/GPIO)
      const anodeHasOnlyDirect = !anodeNet.pins.some(
        (ref) => partById.get(ref.partInstanceId)?.partId === 'resistor',
      )
      const cathodeHasOnlyDirect = !cathodeNet.pins.some(
        (ref) => partById.get(ref.partInstanceId)?.partId === 'resistor',
      )
      if (anodeHasOnlyDirect && cathodeHasOnlyDirect && hasDirectGnd(cathodeNet.pins)) {
        reportedLedIds.add(part.id)
        pushProblem(
          {
            id: `erc:led_no_resistor:${part.id}`,
            source: 'erc',
            severity: 'warning',
            partInstanceId: part.id,
            message: `${part.name} has no resistor in series`,
          },
          false,
        )
      }
    }
  }

  return { problems, blockingErrors, result }
}

export function formatBlockingRunMessage(blockingErrors: readonly EditorProblem[]): string | null {
  if (blockingErrors.length === 0) return null
  if (blockingErrors.length === 1) {
    return `Cannot run: ${blockingErrors[0]!.message}`
  }
  return `Cannot run: ${blockingErrors[0]!.message} (+${blockingErrors.length - 1} more electrical error${blockingErrors.length - 1 === 1 ? '' : 's'})`
}
