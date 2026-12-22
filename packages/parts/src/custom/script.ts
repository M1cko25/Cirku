import { controlScriptValues, type PartControl, type PartControlValue } from '../sdk/controls'
import type {
  BehaviourPinDriverMode,
  PartBehaviourInstance,
  PartBehaviourModule,
  PartBehaviourOutputs,
  PartBehaviourInputs,
  PinDriveOutput,
  ScriptVisualState,
} from '../sdk/behaviour'

/**
 * Live behaviour scripts (step 7.9, ADR-071). The parts package only knows this small, synchronous
 * contract; the locked-down worker that runs the JavaScript lives in the desktop app's sim worker.
 * Everything here is UI-free and deterministic (the seed comes from the placed part's rng).
 */

/** Per-step input a script sees (plain JSON). */
export interface ScriptStepInput {
  readonly timeMs: number
  readonly dtMs: number
  readonly pins: Readonly<
    Record<
      string,
      { digital: boolean; voltage: number; level: string; pwmDuty?: number }
    >
  >
  readonly environment: {
    readonly temperatureC: number
    readonly humidityPct: number
    readonly lightLux: number
    readonly lightNormalized: number
    readonly soilMoisturePct: number
    readonly gasPpm: number
  }
  /** The part's controls by id; empty when it has none (Custom Controls v1). */
  readonly controls: Readonly<Record<string, PartControlValue>>
}

/** What a script's `step()` may return (validated again on this side). */
export interface ScriptStepOutput {
  readonly pinDrives?: Readonly<Record<string, { mode: string; voltage?: number; pwmDuty?: number }>>
  readonly analogVoltages?: Readonly<Record<string, number>>
}

export interface ScriptInstanceInit {
  readonly partInstanceId: string
  readonly partId: string
  readonly pins: readonly string[]
  readonly properties: Readonly<Record<string, unknown>>
  /** Seed for the script's `Math.random` (from the placed part's seeded rng). */
  readonly seed: number
}

export interface ScriptHandle {
  /** Run one step. Throws `Error` (message = reason) when the script fails or runs too long. */
  step(input: ScriptStepInput): ScriptStepOutput
  reset(): void
}

export interface ScriptRunner {
  create(init: ScriptInstanceInit): ScriptHandle
}

/** A script step runs at most this often in simulated time; outputs are held in between. */
export const SCRIPT_STEP_NS = 5_000_000n

const MODES: readonly BehaviourPinDriverMode[] = [
  'output_high',
  'output_low',
  'input',
  'input_pullup',
]

/** Keep only well-formed drives and voltages for known pins (never trust the worker). */
export function sanitiseScriptOutput(
  out: ScriptStepOutput | null | undefined,
  pinIds: ReadonlySet<string>,
): Pick<PartBehaviourOutputs, 'pinDrives' | 'analogVoltages'> {
  const pinDrives: Record<string, PinDriveOutput> = {}
  const analogVoltages: Record<string, number> = {}
  for (const [id, d] of Object.entries(out?.pinDrives ?? {})) {
    if (!pinIds.has(id) || !d || !MODES.includes(d.mode as BehaviourPinDriverMode)) continue
    pinDrives[id] = {
      mode: d.mode as BehaviourPinDriverMode,
      ...(typeof d.voltage === 'number' && Number.isFinite(d.voltage) ? { voltage: d.voltage } : {}),
      ...(typeof d.pwmDuty === 'number' && Number.isFinite(d.pwmDuty)
        ? { pwmDuty: Math.min(1, Math.max(0, d.pwmDuty)) }
        : {}),
    }
  }
  for (const [id, v] of Object.entries(out?.analogVoltages ?? {})) {
    if (pinIds.has(id) && typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 50) {
      analogVoltages[id] = v
    }
  }
  return { pinDrives, analogVoltages }
}

function toStepInput(
  inputs: PartBehaviourInputs,
  controls: readonly PartControl[],
): ScriptStepInput {
  const pins: Record<string, ScriptStepInput['pins'][string]> = {}
  for (const [id, p] of Object.entries(inputs.pins)) {
    pins[id] = {
      digital: p.digital === true,
      voltage: p.voltage ?? 0,
      level: p.level,
      ...(p.pwmDuty !== undefined ? { pwmDuty: p.pwmDuty } : {}),
    }
  }
  const e = inputs.environment
  return {
    timeMs: Number(inputs.timeNs / 1_000_000n),
    dtMs: Number(inputs.dtNs) / 1e6,
    pins,
    environment: {
      temperatureC: e.temperatureC,
      humidityPct: e.humidityPct,
      lightLux: e.lightLux,
      lightNormalized: e.lightNormalized,
      soilMoisturePct: e.soilMoisturePct,
      gasPpm: e.gasPpm,
    },
    controls: controlScriptValues(controls, inputs.controls ?? {}),
  }
}

/**
 * Behaviour module for a custom part whose behaviour is a script. A throwing or too slow script
 * stops only this part: it keeps its last outputs and reports a `script` visual so the viewport
 * can show "Script stopped"; the rest of the simulation is not affected.
 */
export function createScriptBehaviour(partId: string, runner: ScriptRunner): PartBehaviourModule {
  return {
    partIds: [partId],
    fidelity: 'behavioural',
    create(ctx): PartBehaviourInstance {
      const pinIds = new Set(ctx.manifest.pins.map((p) => p.id))
      let handle: ScriptHandle | null = null
      let stopped: string | null = null
      try {
        handle = runner.create({
          partInstanceId: ctx.partInstanceId,
          partId,
          pins: ctx.manifest.pins.map((p) => p.id),
          properties: ctx.properties,
          seed: ctx.rng.nextInt(0x7fffffff),
        })
      } catch (err) {
        stopped = err instanceof Error ? err.message : String(err)
      }
      let nextAtNs = 0n
      let held: Pick<PartBehaviourOutputs, 'pinDrives' | 'analogVoltages'> = {}
      const stoppedVisual = (): ScriptVisualState => ({
        kind: 'script',
        status: 'stopped',
        reason: stopped ?? 'unknown error',
      })
      return {
        reset() {
          nextAtNs = 0n
          held = {}
          if (!handle) return
          try {
            handle.reset()
            stopped = null
          } catch (err) {
            stopped = err instanceof Error ? err.message : String(err)
          }
        },
        step(inputs) {
          if (stopped || !handle) return { ...held, visual: stoppedVisual() }
          if (inputs.timeNs < nextAtNs) return held
          nextAtNs = inputs.timeNs + SCRIPT_STEP_NS
          try {
            held = sanitiseScriptOutput(handle.step(toStepInput(inputs, ctx.manifest.controls ?? [])), pinIds)
            return held
          } catch (err) {
            stopped = err instanceof Error ? err.message : String(err)
            held = {}
            return { visual: stoppedVisual() }
          }
        },
      }
    },
  }
}

/** Starter script the Part Builder offers (and AI tools may copy): a buffer from SIG to OUT. */
export const STARTER_BEHAVIOUR_SCRIPT = `// Behaviour script: runs in a sandbox (no network, no storage), same result every run.
// create() is called once per placed part; step() runs about every 5 ms of simulated time.
module.exports = {
  create(ctx) {
    // ctx.pins = the part's pin ids, ctx.properties = its settings
    return {
      step(inputs) {
        // inputs.pins.SIG = { digital, voltage, level }, inputs.timeMs, inputs.environment
        // inputs.controls.<id> = a control of the part, e.g. if (inputs.controls.up) { ... }
        const high = inputs.pins.SIG ? inputs.pins.SIG.digital : false
        return {
          pinDrives: { OUT: { mode: high ? 'output_high' : 'output_low' } },
          // analogVoltages: { AO: 1.2 },
        }
      },
      reset() {},
    }
  },
}
`
