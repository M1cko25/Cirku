import {
  createEmptyProject,
  IDENTITY_TRANSFORM,
  type PartInstance,
  type ProjectDocument,
  type Wire,
} from '@cirku/project-format'
import { partCatalog } from '@cirku/parts'
import {
  breadboardHoleToWorld,
  collectTakenHoles,
  computeBreadboardContacts,
  getBreadboardGrid,
  KNOWN_THROUGH_HOLE_PINS,
  rotateXZ,
  takenHoleKey,
} from '@cirku/parts/breadboard'
import { findMountOffer, mountedTransform } from '@cirku/parts/mounting'
import type { TemplateBuildOptions } from '@/types/templates'

const roundUm = (v: number) => Math.round(v * 1_000_000) / 1_000_000

const summary = (p: PartInstance) => ({
  id: p.id,
  partId: p.partId,
  position: p.transform.position,
  rotation: p.transform.rotation,
})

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

  /**
   * An expansion board seated on a host header (a shield on the Uno, a DevKit in its base, a HAT on
   * the Pi): same orientation as the host, origin on the header, and `mount` saved in the project
   * (ADR-091). The host must already be added.
   */
  mounted(
    id: string,
    partId: string,
    name: string,
    hostId: string,
    header: string,
    properties: Record<string, unknown> = {},
  ): this {
    const host = this.doc.parts.find((p) => p.id === hostId)
    if (!host) throw new Error(`template: host "${hostId}" is not placed yet`)
    const offer = findMountOffer(host.partId, header, partCatalog)
    if (!offer) throw new Error(`template: "${host.partId}" has no "${header}" header`)
    this.doc.parts.push({
      id,
      partId,
      name,
      transform: { ...IDENTITY_TRANSFORM, ...mountedTransform(host, offer) },
      properties,
      pinLabels: {},
      mount: { hostId, header },
    } satisfies PartInstance)
    return this
  }

  /** A part with a full rotation (quaternion x, y, z, w), e.g. a camera board stood on its edge. */
  tilted(
    id: string,
    partId: string,
    name: string,
    position: [number, number, number],
    rotation: [number, number, number, number],
    properties: Record<string, unknown> = {},
    mount?: PartInstance['mount'],
  ): this {
    this.doc.parts.push({
      id,
      partId,
      name,
      transform: { ...IDENTITY_TRANSFORM, position, rotation },
      properties,
      pinLabels: {},
      ...(mount ? { mount } : {}),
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

  /** A flat, pre-cut jumper between two breadboard holes: `a1` to `bottom_neg_3` on `boardId`. */
  jumper(boardId: string, from: string, to: string, color: string): this {
    this.wire(`${boardId}.${from}`, `${boardId}.${to}`, color)
    this.doc.wires[this.doc.wires.length - 1]!.style = 'straight'
    return this
  }

  /**
   * A through-hole part pushed into a breadboard: leg `pinId` goes into `holeId`, the other legs
   * follow from the part's leg layout (`rotationY` as in `part`). Throws when a leg misses its hole
   * or lands in one that is taken, so a template can't ship a part that only looks seated.
   */
  seat(
    id: string,
    partId: string,
    name: string,
    boardId: string,
    pinId: string,
    holeId: string,
    properties: Record<string, unknown> = {},
    rotationY = 0,
  ): this {
    const board = this.doc.parts.find((p) => p.id === boardId)
    const hole = board && getBreadboardGrid(board.partId)?.holes.find((h) => h.holeId === holeId)
    const legs = KNOWN_THROUGH_HOLE_PINS[partId]
    const leg = legs?.find((p) => p.pinId === pinId)
    if (!board || !hole || !legs || !leg) {
      throw new Error(`template: can't seat ${partId}.${pinId} in ${boardId}.${holeId}`)
    }
    const taken = collectTakenHoles({ parts: this.doc.parts.map(summary), wires: this.doc.wires })
    const [hx, hy, hz] = breadboardHoleToWorld(
      { id: board.id, partId: board.partId, ...board.transform },
      hole,
    )
    const [lx, lz] = rotateXZ(leg.x, leg.z, rotationY)
    this.part(id, partId, name, roundUm(hx - lx), roundUm(hz - lz), properties, rotationY, hy)
    const seated = computeBreadboardContacts(this.doc.parts.map(summary)).filter(
      (c) => c.from.partInstanceId === id,
    )
    if (seated.length !== legs.length) throw new Error(`template: ${id} misses a hole`)
    for (const c of seated) {
      if (taken.has(takenHoleKey(c.to.partInstanceId, c.to.pinId))) {
        throw new Error(`template: ${id}.${c.from.pinId} lands in a taken hole ${c.to.pinId}`)
      }
    }
    return this
  }

  /** Where the 3D view looks when the template opens: the circuit fills the picture. */
  view(target: [number, number, number], position: [number, number, number]): this {
    this.doc.scene = { ...this.doc.scene, camera: { preset: 'orbit', target, position } }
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

/**
 * Wire colours of the circuit-building skill (section 4): one per voltage, black for ground, and a
 * colour per kind of signal that can't be mistaken for a supply.
 */
export const WIRE = {
  /** More than 5 V: a 9 V battery, a 12 V supply. */
  v12: '#dc2626',
  v5: '#f97316',
  /** 3.3 V rails and the 3 V battery pack. */
  v3: '#eab308',
  ground: '#1e293b',
  signal: '#22c55e',
  analog: '#3b82f6',
  data: '#06b6d4',
  serial: '#a855f7',
} as const

/** Quarter turn about X: a board lying flat now faces +Z (the lens of a camera board looks into the room). */
export const STAND_UP: [number, number, number, number] = [Math.SQRT1_2, 0, 0, Math.SQRT1_2]

/** A quarter turn about Y, for `part` and `seat`. */
export const QUARTER = Math.PI / 2
