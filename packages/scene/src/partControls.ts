import { Quaternion, Vector3, type Object3D } from 'three'
import { findControlAtPoint, type PartControl } from '@cirku/parts/sdk'

/**
 * Hands-on controls on the 3D model (Custom Controls v1, C): the screws of modules, and the
 * buttons, switches, sliders and tap spots of user-built parts.
 */

/** Something on the model that turns: a module's screw, or a user-built part's potentiometer. */
export interface ViewportKnob {
  /** Trimmer id or control id. */
  id: string
  label: string
  /** Node that turns; a slider placed on something else has none, but can still be clicked. */
  node?: string
  /** How far it is turned, `0..1`. */
  ratio: number
}

export type ControlHit =
  { kind: 'knob'; knob: ViewportKnob } | { kind: 'control'; control: PartControl }

/** Turning range of small potentiometers, in degrees. */
const KNOB_SPAN_DEG = 270
/** A module's screw is only 2 mm wide: clicks this close count. */
const KNOB_REACH_M = 0.004
const PRESS_TRAVEL_M = 0.001
const UP = new Vector3(0, 1, 0)

/** Turn every knob node to its ratio, about the board's vertical axis. */
export function applyKnobs(root: Object3D, knobs: readonly ViewportKnob[]): void {
  for (const k of knobs) {
    const node = k.node ? root.getObjectByName(k.node) : undefined
    if (!node) continue
    const rest = (node.userData.cirkuRestTurn ??= node.quaternion.clone()) as Quaternion
    const ratio = Math.min(1, Math.max(0, Number.isFinite(k.ratio) ? k.ratio : 0.5))
    const rad = ((ratio - 0.5) * KNOB_SPAN_DEG * Math.PI) / 180
    node.quaternion.copy(rest).multiply(new Quaternion().setFromAxisAngle(UP, -rad))
  }
}

/** Sink the caps of the controls that are pressed (or switched on) by a millimetre. */
export function applyPressedControls(
  root: Object3D,
  controls: readonly PartControl[],
  pressedIds: readonly string[],
): void {
  for (const c of controls) {
    if (c.kind !== 'button' && c.kind !== 'switch') continue
    const cap = c.spot?.featureId && root.getObjectByName(`ctrl_${c.spot.featureId}`)
    if (!cap) continue
    const restY = (cap.userData.cirkuRestY ??= cap.position.y) as number
    cap.position.y = pressedIds.includes(c.id) ? restY - PRESS_TRAVEL_M : restY
  }
}

/** What a click on the model works: `point` is the hit in world space. */
export function findControlHit(
  root: Object3D,
  point: Vector3,
  knobs: readonly ViewportKnob[],
  controls: readonly PartControl[],
): ControlHit | null {
  const local = root.worldToLocal(point.clone())
  const control = findControlAtPoint(controls, [local.x, local.y, local.z])
  if (control) {
    const knob = control.kind === 'slider' ? knobs.find((k) => k.id === control.id) : undefined
    return knob ? { kind: 'knob', knob } : { kind: 'control', control }
  }
  let best: ViewportKnob | null = null
  let bestDist = KNOB_REACH_M
  const at = new Vector3()
  for (const k of knobs) {
    const node = k.node ? root.getObjectByName(k.node) : undefined
    if (!node) continue
    const dist = root.worldToLocal(node.getWorldPosition(at)).distanceTo(local)
    if (dist <= bestDist) {
      bestDist = dist
      best = k
    }
  }
  return best ? { kind: 'knob', knob: best } : null
}

export function knobsEqual(a: readonly ViewportKnob[], b: readonly ViewportKnob[]): boolean {
  return (
    a.length === b.length &&
    a.every((k, i) => {
      const o = b[i]!
      return k.id === o.id && k.node === o.node && Math.abs(k.ratio - o.ratio) < 1e-4
    })
  )
}
