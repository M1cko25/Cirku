import type { PartBehaviourModule, PartInitContext } from '../sdk'
import type { PartManifest, PartPin } from '../types'

/**
 * Behaviour templates for custom parts (3D Asset Plan 7.3): simple parts get a behaviour without new
 * code. Deterministic and UI-free like every Part SDK v1 behaviour.
 */
export const BEHAVIOUR_TEMPLATES = ['digital_out', 'analog_out'] as const
export type BehaviourTemplateId = (typeof BEHAVIOUR_TEMPLATES)[number]

export const BEHAVIOUR_TEMPLATE_LABELS: Readonly<Record<BehaviourTemplateId, string>> = {
  digital_out: 'Digital output',
  analog_out: 'Analog output',
}

/** Default properties a template adds to a part so the inspector can change them. */
export const BEHAVIOUR_TEMPLATE_PROPERTIES: Readonly<
  Record<BehaviourTemplateId, Readonly<Record<string, unknown>>>
> = {
  digital_out: { output_level: 'low' },
  analog_out: { output_voltage: 2.5 },
}

const DIGITAL_OUT_NAMES = ['OUT', 'DO', 'SIG', 'S', 'D0']
const ANALOG_OUT_NAMES = ['AO', 'OUT', 'SIG', 'A0', 'S']

function pickPin(pins: readonly PartPin[], names: readonly string[], types: readonly string[]) {
  for (const name of names) {
    const hit = pins.find((p) => p.id.toUpperCase() === name || p.label.toUpperCase() === name)
    if (hit) return hit
  }
  return pins.find((p) => types.includes(p.type))
}

/** The pin a template drives on `manifest`, or `null` if the part has no suitable pin. */
export function findTemplateOutputPin(
  template: BehaviourTemplateId,
  manifest: Pick<PartManifest, 'pins'>,
): PartPin | null {
  return template === 'digital_out'
    ? (pickPin(manifest.pins, DIGITAL_OUT_NAMES, ['digital', 'pwm']) ?? null)
    : (pickPin(manifest.pins, ANALOG_OUT_NAMES, ['analog']) ?? null)
}

/** Build a behaviour module for one custom part id from a template. */
export function createTemplateBehaviour(
  template: BehaviourTemplateId,
  partId: string,
): PartBehaviourModule {
  return {
    partIds: [partId],
    fidelity: 'behavioural',
    create(ctx: PartInitContext) {
      const pin = findTemplateOutputPin(template, ctx.manifest)
      return {
        reset() {},
        step() {
          if (!pin) return {}
          if (template === 'digital_out') {
            const high = ctx.properties.output_level === 'high'
            return {
              pinDrives: { [pin.id]: { mode: high ? 'output_high' : 'output_low' } },
              visual: { kind: 'sensor', readings: { output: high ? 'HIGH' : 'LOW' } },
            }
          }
          const raw = ctx.properties.output_voltage
          const v = typeof raw === 'number' && Number.isFinite(raw) ? raw : 2.5
          const clamped = Math.min(5, Math.max(0, v))
          return {
            analogVoltages: { [pin.id]: clamped },
            visual: { kind: 'sensor', readings: { voltage: clamped } },
          }
        },
      }
    },
  }
}

/**
 * Reuse an existing part's behaviour for a custom part ("based on"). The base module still sees its
 * own part id, so modules that switch on `ctx.partId` keep working.
 */
export function createAliasBehaviour(
  base: PartBehaviourModule,
  basePartId: string,
  partId: string,
): PartBehaviourModule {
  return {
    partIds: [partId],
    fidelity: base.fidelity,
    create(ctx) {
      return base.create({ ...ctx, partId: basePartId })
    },
  }
}
