import {
  controlSourcePartId,
  formatTrimmerValue,
  normaliseControlValue,
  trimmerRatio,
  trimmersOf,
  trimmerValueAt,
  type PartControl,
  type PartControlOf,
  type PartControlValues,
  type PartTrimmer,
} from '@cirku/parts/sdk'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance } from '@cirku/project-format'
import type { ViewportKnob, ViewportPartItem } from '@cirku/scene'

/** What the 3D view needs to show and work a part's controls (Custom Controls v1, C and G). */

/** Something with a slider of its own in the 3D view: a module's screw or a user-built slider. */
export type KnobTarget =
  | { kind: 'trimmer'; id: string; label: string; trimmer: PartTrimmer }
  | { kind: 'slider'; id: string; label: string; control: PartControlOf<'slider'> }

export function knobTargets(partId: string, manifest: PartManifest | undefined): KnobTarget[] {
  return [
    ...trimmersOf(partId, manifest).map((trimmer): KnobTarget => ({
      kind: 'trimmer',
      id: trimmer.id,
      label: trimmer.label,
      trimmer,
    })),
    ...(manifest?.controls ?? []).flatMap((control): KnobTarget[] =>
      control.kind === 'slider' && control.spot
        ? [{ kind: 'slider', id: control.id, label: control.label, control }]
        : [],
    ),
  ]
}

export function knobRatio(target: KnobTarget, value: number): number {
  return trimmerRatio(target.kind === 'trimmer' ? target.trimmer : target.control, value)
}

/** The value at a turn of `0..1`, on the target's own steps. */
export function knobValueAt(target: KnobTarget, ratio: number): number {
  if (target.kind === 'trimmer') return trimmerValueAt(target.trimmer, ratio)
  const v = trimmerValueAt(target.control, ratio)
  return (normaliseControlValue(target.control, v) as number | undefined) ?? v
}

export function knobText(target: KnobTarget, value: number): string {
  return formatTrimmerValue(
    target.kind === 'trimmer' ? target.trimmer : { unit: target.control.unit ?? '' },
    value,
  )
}

export interface ControlReaders {
  trimmer: (part: PartInstance, trimmer: PartTrimmer) => number
  controls: (part: PartInstance) => PartControlValues
}

export function knobValue(target: KnobTarget, part: PartInstance, read: ControlReaders): number {
  if (target.kind === 'trimmer') return read.trimmer(part, target.trimmer)
  const v = read.controls(part)[target.id]
  return typeof v === 'number' ? v : target.control.start
}

const EMPTY: readonly never[] = []

export function viewportControlState(
  part: PartInstance,
  manifest: PartManifest | undefined,
  read: ControlReaders,
  /** Turned right now by the 3D slider, before it is saved. */
  preview: { partId: string; id: string; value: number } | null,
): Pick<ViewportPartItem, 'controlPartId' | 'controls' | 'pressedControls' | 'knobs'> {
  const controls: readonly PartControl[] = manifest?.controls ?? EMPTY
  const placed = controls.length > 0 ? controls.filter((c) => 'spot' in c && c.spot) : EMPTY
  const values: PartControlValues = placed.length > 0 ? read.controls(part) : {}
  const knobs = knobTargets(part.partId, manifest).map((target): ViewportKnob => {
    const value =
      preview?.partId === part.id && preview.id === target.id
        ? preview.value
        : knobValue(target, part, read)
    const spotOn = target.kind === 'slider' ? target.control.spot?.featureId : undefined
    return {
      id: target.id,
      label: target.label,
      node: target.kind === 'trimmer' ? target.trimmer.node : spotOn && `ctrl_${spotOn}`,
      ratio: knobRatio(target, value),
    }
  })
  return {
    controlPartId: controlSourcePartId(part.partId, manifest),
    controls: placed,
    pressedControls: placed.filter((c) => values[c.id] === true).map((c) => c.id),
    knobs,
  }
}
