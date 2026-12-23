import { controlSourcePartId, type PartControl, type PartControlOf } from './controls'

/**
 * Onboard potentiometers of the library modules (ADR-099): the little screw that sets a sensor's
 * threshold, a converter's output or an LCD's contrast. Each one turns a normal part property, so
 * its position is saved with the project and shows in the Properties list too.
 */
export interface PartTrimmer {
  readonly id: string
  readonly label: string
  /** The property it sets, in the property's stored unit. */
  readonly property: string
  readonly min: number
  readonly max: number
  readonly step: number
  /** Used when neither the part nor its manifest has the property. */
  readonly fallback: number
  /** How the value reads: shown value = stored value * `factor`, in `unit`. */
  readonly unit: string
  readonly factor?: number
  /** Fine at the low end: delays and gas levels span several powers of ten. */
  readonly log?: boolean
  /** The screw in the 3D model; absent when the model does not show it (inspector only). */
  readonly node?: string
}

const threshold: PartTrimmer = {
  id: 'sensitivity',
  label: 'DO threshold',
  property: 'threshold',
  min: 0,
  max: 1,
  step: 0.01,
  fallback: 0.5,
  unit: '%',
  factor: 100,
  node: 'ctrl_sensitivity',
}

const gasThreshold: PartTrimmer = {
  id: 'sensitivity',
  label: 'DO threshold',
  property: 'threshold_ppm',
  min: 10,
  max: 10_000,
  step: 10,
  fallback: 1000,
  unit: 'ppm',
  log: true,
}

export const PART_TRIMMERS: Readonly<Record<string, readonly PartTrimmer[]>> = {
  ldr_module: [threshold],
  soil_module: [threshold],
  pir_hcsr501: [
    {
      id: 'sensitivity',
      label: 'Range',
      property: 'range_m',
      min: 3,
      max: 7,
      step: 0.1,
      fallback: 7,
      unit: 'm',
      node: 'ctrl_sensitivity',
    },
    {
      id: 'delay',
      label: 'Hold delay',
      property: 'delay_s',
      min: 0.3,
      max: 300,
      step: 0.1,
      fallback: 5,
      unit: 's',
      log: true,
      node: 'ctrl_delay',
    },
  ],
  ir_obstacle: [
    {
      id: 'sensitivity',
      label: 'Range',
      property: 'range_m',
      min: 0.02,
      max: 0.3,
      step: 0.005,
      fallback: 0.3,
      unit: 'cm',
      factor: 100,
      node: 'ctrl_sensitivity',
    },
  ],
  mq135: [gasThreshold],
  mq2: [gasThreshold],
  flame_sensor: [{ ...threshold, label: 'Flame threshold', min: 0.02, fallback: 0.3 }],
  rain_sensor: [{ ...threshold, fallback: 0.3 }],
  turbidity_sensor: [
    {
      id: 'sensitivity',
      label: 'DO threshold',
      property: 'threshold_ntu',
      min: 10,
      max: 3000,
      step: 10,
      fallback: 1000,
      unit: 'NTU',
      log: true,
      node: 'ctrl_sensitivity',
    },
  ],
  buck_lm2596: [
    {
      id: 'vout',
      label: 'Output voltage',
      property: 'vout',
      min: 1.25,
      max: 35,
      step: 0.05,
      fallback: 5,
      unit: 'V',
      node: 'ctrl_vout',
    },
  ],
  lcd_1602_i2c: [
    {
      id: 'contrast',
      label: 'Contrast',
      property: 'contrast',
      min: 0,
      max: 100,
      step: 1,
      fallback: 50,
      unit: '%',
      node: 'ctrl_contrast',
    },
  ],
}

type ManifestLike = Parameters<typeof controlSourcePartId>[1]

/** The onboard potentiometers of a part; a user's copy of a module has the module's. */
export function trimmersOf(partId: string, manifest?: ManifestLike): readonly PartTrimmer[] {
  return PART_TRIMMERS[controlSourcePartId(partId, manifest)] ?? []
}

/** Is this property one that a screw on the part turns (so it may change while running)? */
export function isTrimmerProperty(
  partId: string,
  manifest: ManifestLike,
  property: string,
): boolean {
  return trimmersOf(partId, manifest).some((t) => t.property === property)
}

export function trimmerValue(
  trimmer: PartTrimmer,
  properties: Readonly<Record<string, unknown>> | undefined,
  defaults?: Readonly<Record<string, unknown>>,
): number {
  for (const v of [properties?.[trimmer.property], defaults?.[trimmer.property]]) {
    if (typeof v === 'number' && Number.isFinite(v)) return v
  }
  return trimmer.fallback
}

type Travel = Pick<PartTrimmer, 'min' | 'max' | 'step' | 'log'>

/** How far the screw is turned, `0..1`. */
export function trimmerRatio(t: Travel, value: number): number {
  const v = Math.min(t.max, Math.max(t.min, value))
  if (t.max <= t.min) return 0
  if (t.log && t.min > 0) return Math.log(v / t.min) / Math.log(t.max / t.min)
  return (v - t.min) / (t.max - t.min)
}

/** The value at a turn of `0..1`, rounded to what people can read off a slider. */
export function trimmerValueAt(t: Travel, ratio: number): number {
  const r = Math.min(1, Math.max(0, ratio))
  if (r === 0) return t.min
  if (r === 1) return t.max
  if (t.log && t.min > 0) {
    const v = t.min * Math.pow(t.max / t.min, r)
    return Math.max(t.min, Number(v.toPrecision(2)))
  }
  const steps = Math.round((r * (t.max - t.min)) / t.step)
  return Math.min(t.max, Number((t.min + steps * t.step).toPrecision(10)))
}

export function formatTrimmerValue(t: Pick<PartTrimmer, 'unit' | 'factor'>, value: number): string {
  const shown = Number((value * (t.factor ?? 1)).toPrecision(4))
  return t.unit ? `${shown} ${t.unit}` : String(shown)
}

/** Sliders of a user-built part that its maker placed on the board as a potentiometer. */
export function knobControls(
  controls: readonly PartControl[] | undefined,
): (PartControlOf<'slider'> & { spot: NonNullable<PartControlOf<'slider'>['spot']> })[] {
  return (controls ?? []).flatMap((c) => (c.kind === 'slider' && c.spot ? [{ ...c, spot: c.spot }] : []))
}
