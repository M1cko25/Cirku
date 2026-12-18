import { partCatalog } from '@cirku/parts'
import { IDENTITY_TRANSFORM, type PartInstance, type Wire } from '@cirku/project-format'
import type { SimBoardConfig, SimSessionConfig } from '../simTypes'

/**
 * Small circuit builder for the output-parts audit tests: parts and wires by id, with the real
 * library manifests, run through `SimSessionCore` (the code path the app uses).
 */
export class AuditCircuit {
  readonly parts: PartInstance[] = []
  readonly wires: Wire[] = []
  #seq = 0

  add(
    id: string,
    partId: string,
    properties: Record<string, unknown> = {},
    position: [number, number, number] = [this.parts.length * 0.3, 0.8, 0],
  ): this {
    this.parts.push({
      id,
      partId,
      name: id,
      transform: { ...IDENTITY_TRANSFORM, position },
      properties,
      pinLabels: {},
    } as PartInstance)
    return this
  }

  /** `a` and `b` are `partId.pinId`. */
  wire(a: string, b: string): this {
    const [ap, apin] = a.split('.') as [string, string]
    const [bp, bpin] = b.split('.') as [string, string]
    this.wires.push({
      id: `w${++this.#seq}`,
      from: { partInstanceId: ap, pinId: apin },
      to: { partInstanceId: bp, pinId: bpin },
      color: '#22aa55',
      bends: [],
    })
    return this
  }

  config(
    boards: readonly SimBoardConfig[],
    extra: Partial<Pick<SimSessionConfig, 'benchSupplies' | 'potRatios'>> = {},
  ): SimSessionConfig {
    const manifests = [...new Set(this.parts.map((p) => p.partId))].map((id) => {
      const m = partCatalog.get(id)
      if (!m) throw new Error(`unknown part ${id}`)
      return m
    })
    return {
      seed: 1,
      parts: this.parts,
      wires: this.wires,
      contacts: [],
      manifests,
      boards,
      customBehaviours: [],
      world: {
        environment: { temperatureC: 22, humidityPct: 50, lightLux: 300 },
        scene: { models: [] },
      },
      pressedButtons: [],
      potRatios: extra.potRatios ?? {},
      benchSupplies: extra.benchSupplies ?? {},
    } as unknown as SimSessionConfig
  }
}
