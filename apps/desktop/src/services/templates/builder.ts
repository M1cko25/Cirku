import {
  createEmptyProject,
  IDENTITY_TRANSFORM,
  type PartInstance,
  type ProjectDocument,
  type Wire,
} from '@cirku/project-format'
import type { TemplateBuildOptions } from '@/types/templates'

/** Small helper the templates use to lay out parts and wires by id (positions in metres). */
export class TemplateBuilder {
  readonly doc: ProjectDocument
  #wireSeq = 0

  constructor(name: string, options: TemplateBuildOptions) {
    this.doc = createEmptyProject({ id: options.id, name, now: options.now })
  }

  part(
    id: string,
    partId: string,
    name: string,
    x: number,
    z: number,
    properties: Record<string, unknown> = {},
    rotationY = 0,
    y = 0,
  ): this {
    const half = rotationY / 2
    this.doc.parts.push({
      id,
      partId,
      name,
      transform: {
        ...IDENTITY_TRANSFORM,
        position: [x, y, z],
        rotation: [0, Math.sin(half), 0, Math.cos(half)],
      },
      properties,
      pinLabels: {},
    } satisfies PartInstance)
    return this
  }

  /** `a` and `b` are `partId.pinId`. */
  wire(a: string, b: string, color: string): this {
    const [ap, apin] = a.split('.') as [string, string]
    const [bp, bpin] = b.split('.') as [string, string]
    this.doc.wires.push({
      id: `wire-${++this.#wireSeq}`,
      from: { partInstanceId: ap, pinId: apin },
      to: { partInstanceId: bp, pinId: bpin },
      color,
      bends: [],
    } satisfies Wire)
    return this
  }

  /**
   * A breadboard whose top rails share one supply pin and one ground pin among several parts,
   * so no pin gets more than one wire end (step 3.0). `supply`/`ground` and the lists are
   * `partId.pinId`.
   */
  powerRails(
    id: string,
    x: number,
    z: number,
    supply: string,
    ground: string,
    vcc: readonly string[],
    gnd: readonly string[],
  ): this {
    this.part(id, 'breadboard_400', 'Breadboard', x, z)
    this.wire(supply, `${id}.top_pos_1`, WIRE.power)
    this.wire(ground, `${id}.top_neg_1`, WIRE.ground)
    vcc.forEach((pin, i) => this.wire(pin, `${id}.top_pos_${3 + 2 * i}`, WIRE.power))
    gnd.forEach((pin, i) => this.wire(pin, `${id}.top_neg_${3 + 2 * i}`, WIRE.ground))
    return this
  }

  /** A board with its firmware: adds the device and the main source file. */
  firmware(partInstanceId: string, language: 'arduino' | 'python', content: string): this {
    const mainFile = `${partInstanceId}/${language === 'python' ? 'main.py' : 'sketch.ino'}`
    this.doc.devices.push({
      id: `dev-${partInstanceId}`,
      partInstanceId,
      language,
      mainFile,
    })
    this.doc.files.push({ path: mainFile, content })
    return this
  }
}

export const WIRE = {
  power: '#ef4444',
  ground: '#111827',
  signal: '#22c55e',
  data: '#3b82f6',
  serial: '#f59e0b',
} as const
