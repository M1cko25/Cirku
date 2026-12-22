import type { PartBehaviourModule } from '../sdk/behaviour'
import { controlVoltages, type PartControl } from '../sdk/controls'
import { getSpecFeatureSpot } from '../spec/geometry'
import type { PartSpec } from '../spec/schema'

/**
 * Fill in where controls sit from the board items they are on, so the saved part can be clicked
 * without its spec. A control on an item that is gone keeps its old spot (the checklist reports it).
 */
export function resolveControlSpots(
  controls: readonly PartControl[],
  spec: PartSpec | null,
): PartControl[] {
  return controls.map((c) => {
    if (!('spot' in c) || !c.spot) return { ...c }
    if (c.spot.featureId === undefined || !spec) return { ...c, spot: { ...c.spot } }
    const at = getSpecFeatureSpot(spec, c.spot.featureId)
    if (!at) return { ...c, spot: { ...c.spot } }
    return {
      ...c,
      spot: {
        featureId: c.spot.featureId,
        position: [at.position[0], at.position[1], at.position[2]],
        sizeMm: [at.sizeMm[0], at.sizeMm[1]],
        rotationDeg: at.rotationDeg,
      },
    }
  })
}

/** Add "set a pin's voltage" sliders to a part's behaviour (or make one when it has none). */
export function withControlVoltages(
  base: PartBehaviourModule | null,
  partId: string,
  controls: readonly PartControl[] | undefined,
): PartBehaviourModule | null {
  const list = controls ?? []
  if (!list.some((c) => c.kind === 'slider' && c.action.kind === 'set_voltage')) return base
  return {
    partIds: [partId],
    fidelity: base?.fidelity ?? 'behavioural',
    create(ctx) {
      const inner = base?.create(ctx)
      return {
        ...(inner?.i2c ? { i2c: inner.i2c } : {}),
        reset() {
          inner?.reset()
        },
        step(inputs) {
          const out = inner?.step(inputs) ?? {}
          return {
            ...out,
            analogVoltages: {
              ...out.analogVoltages,
              ...controlVoltages(list, inputs.controls ?? {}),
            },
          }
        },
      }
    },
  }
}
