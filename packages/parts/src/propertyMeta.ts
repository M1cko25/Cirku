import { IMX219, IMX708, OV2640 } from './camera'

export type LedColorName = 'red' | 'green' | 'blue' | 'yellow' | 'white' | 'orange'

export interface LedColorSwatch {
  value: LedColorName
  label: string
  swatchHex: string
  lensHex: string
}

export const LED_COLOR_SWATCHES: readonly LedColorSwatch[] = [
  { value: 'red', label: 'Red', swatchHex: '#ef4444', lensHex: '#d01f19' },
  { value: 'green', label: 'Green', swatchHex: '#22c55e', lensHex: '#16a34a' },
  { value: 'blue', label: 'Blue', swatchHex: '#3b82f6', lensHex: '#2563eb' },
  { value: 'yellow', label: 'Yellow', swatchHex: '#eab308', lensHex: '#eab308' },
  { value: 'white', label: 'White', swatchHex: '#f4f4f5', lensHex: '#f4f4f5' },
  { value: 'orange', label: 'Orange', swatchHex: '#f97316', lensHex: '#f97316' },
]

export interface ChoiceOption {
  value: string
  label: string
}

export interface NumberPropertyMeta {
  kind: 'number'
  label: string
  /** Canonical base unit symbol (e.g. 'Ω', 'F', 'Hz', 'A', 'V', 's', 'm', 'Ah', '%', '°', ''). */
  unit: string
  /** Unit of the raw numeric value stored in part.json when scaled (e.g. 'mA', 'ms', 'µs', 'mm'). */
  storageUnit?: string
  /** Multiplier converting a stored number into `unit` (e.g. 1e-3 for mA -> A, 100 for 0.05 -> 5%). */
  storageToBaseFactor?: number
  /** Minimum allowed stored value. */
  min?: number
  /** Maximum allowed stored value. */
  max?: number
  integer?: boolean
}

export interface ChoicePropertyMeta {
  kind: 'choice'
  label: string
  options: readonly ChoiceOption[]
}

export interface BooleanPropertyMeta {
  kind: 'boolean'
  label: string
}

export interface ColorPropertyMeta {
  kind: 'color'
  label: string
  swatches: readonly LedColorSwatch[]
}

export interface TextPropertyMeta {
  kind: 'text'
  label: string
  /** Shown masked with a reveal toggle (e.g. a Wi-Fi password). */
  secret?: boolean
  maxLength?: number
  /** Allow an empty value (e.g. an open Wi-Fi network has no password). */
  allowEmpty?: boolean
}

export interface ReadOnlyPropertyMeta {
  kind: 'read-only'
  label: string
  unit?: string
  storageToBaseFactor?: number
}

export type PropertyMeta =
  | NumberPropertyMeta
  | ChoicePropertyMeta
  | BooleanPropertyMeta
  | ColorPropertyMeta
  | TextPropertyMeta
  | ReadOnlyPropertyMeta

export type PropertyKind = PropertyMeta['kind']

/**
 * Typed metadata for every property key in `packages/parts/src/*\/*\/part.json`.
 * Unknown keys automatically fall back to a plain read-only row via `getPropertyMeta`.
 */
export const PROPERTY_META: Readonly<Record<string, PropertyMeta>> = {
  // --- Wi-Fi router (network, ADR-042; Network and Dashboard v1 section A) ---
  ssid: { kind: 'text', label: 'Network name (SSID)', maxLength: 32 },
  password: { kind: 'text', label: 'Password', secret: true, maxLength: 63, allowEmpty: true },
  channel: { kind: 'number', label: 'Channel', unit: '', min: 1, max: 13, integer: true },
  tx_power_dbm: { kind: 'number', label: 'Transmit power', unit: 'dBm', min: 0, max: 30 },
  enabled: { kind: 'boolean', label: 'Powered on' },
  // --- Color ---
  color: {
    kind: 'color',
    label: 'Color',
    swatches: LED_COLOR_SWATCHES,
  },

  // --- Choices ---
  kind: {
    kind: 'choice',
    label: 'Buzzer type',
    options: [
      { value: 'active', label: 'Active' },
      { value: 'passive', label: 'Passive' },
    ],
  },
  type: {
    kind: 'choice',
    label: 'Type',
    options: [
      { value: 'npn', label: 'NPN' },
      { value: 'pnp', label: 'PNP' },
    ],
  },
  common: {
    kind: 'choice',
    label: 'Common pin',
    options: [
      { value: 'anode', label: 'Common anode' },
      { value: 'cathode', label: 'Common cathode' },
    ],
  },
  active: {
    kind: 'choice',
    label: 'Active level',
    options: [
      { value: 'high', label: 'Active high' },
      { value: 'low', label: 'Active low' },
    ],
  },
  trigger: {
    kind: 'choice',
    label: 'Trigger',
    options: [
      { value: 'high', label: 'Active high' },
      { value: 'low', label: 'Active low' },
    ],
  },
  mode: {
    kind: 'choice',
    label: 'Mode',
    options: [
      { value: 'momentary', label: 'Momentary' },
      { value: 'toggle', label: 'Toggle' },
    ],
  },
  taper: {
    kind: 'choice',
    label: 'Taper',
    options: [
      { value: 'linear', label: 'Linear' },
      { value: 'logarithmic', label: 'Logarithmic' },
    ],
  },
  order: {
    kind: 'choice',
    label: 'Color order',
    options: [
      { value: 'GRB', label: 'GRB' },
      { value: 'RGB', label: 'RGB' },
      { value: 'GRBW', label: 'GRBW' },
    ],
  },
  backlight: {
    kind: 'choice',
    label: 'Backlight',
    options: [
      { value: 'blue', label: 'Blue' },
      { value: 'green', label: 'Green' },
      { value: 'white', label: 'White' },
    ],
  },

  // --- Booleans ---
  polarized: {
    kind: 'boolean',
    label: 'Polarized',
  },
  retrigger: {
    kind: 'boolean',
    label: 'Retriggerable',
  },
  en_jumpers: {
    kind: 'boolean',
    label: 'Enable jumpers',
  },

  // --- Editable Numbers ---
  resistance: {
    kind: 'number',
    label: 'Resistance',
    unit: 'Ω',
    min: 0,
  },
  capacitance: {
    kind: 'number',
    label: 'Capacitance',
    unit: 'F',
    min: 0,
  },
  tolerance: {
    kind: 'number',
    label: 'Tolerance',
    unit: '%',
    storageToBaseFactor: 100,
    min: 0,
    max: 1,
  },
  forward_voltage: {
    kind: 'number',
    label: 'Forward voltage',
    unit: 'V',
    min: 0,
  },
  max_current_ma: {
    kind: 'number',
    label: 'Max current',
    unit: 'A',
    storageUnit: 'mA',
    storageToBaseFactor: 1e-3,
    min: 0,
  },
  tone_hz: {
    kind: 'number',
    label: 'Tone',
    unit: 'Hz',
    min: 1,
  },
  resonant_hz: {
    kind: 'number',
    label: 'Resonant frequency',
    unit: 'Hz',
    min: 1,
  },
  zener_voltage: {
    kind: 'number',
    label: 'Zener voltage',
    unit: 'V',
    min: 0,
  },
  bounce_ms: {
    kind: 'number',
    label: 'Bounce time',
    unit: 's',
    storageUnit: 'ms',
    storageToBaseFactor: 1e-3,
    min: 0,
  },
  delay_s: {
    kind: 'number',
    label: 'Hold delay',
    unit: 's',
    min: 0,
  },
  period_s: {
    kind: 'number',
    label: 'Sample period',
    unit: 's',
    min: 0.1,
  },
  output_level: {
    kind: 'choice',
    label: 'Output level',
    options: [
      { value: 'low', label: 'LOW' },
      { value: 'high', label: 'HIGH' },
    ],
  },
  output_voltage: {
    kind: 'number',
    label: 'Output voltage',
    unit: 'V',
    min: 0,
    max: 5,
  },
  threshold: {
    kind: 'number',
    label: 'Threshold',
    unit: '',
    min: 0,
    max: 1,
  },
  vout: {
    kind: 'number',
    label: 'Output voltage',
    unit: 'V',
    min: 0,
  },
  contrast: { kind: 'number', label: 'Contrast', unit: '%', min: 0, max: 100 },
  v_nominal: {
    kind: 'number',
    label: 'Nominal voltage',
    unit: 'V',
    min: 0,
  },
  // --- Bench power supply (bench_psu, step 3.11) ---
  v_set: {
    kind: 'number',
    label: 'Voltage',
    unit: 'V',
    min: 0,
    max: 30,
  },
  i_limit: {
    kind: 'number',
    label: 'Current limit',
    unit: 'A',
    min: 0,
    max: 5,
  },
  output_on: {
    kind: 'boolean',
    label: 'Output',
  },
  v_max: { kind: 'read-only', label: 'Max voltage', unit: 'V' },
  i_max: { kind: 'read-only', label: 'Max current', unit: 'A' },
  capacity_mah: {
    kind: 'number',
    label: 'Capacity',
    unit: 'Ah',
    storageUnit: 'mAh',
    storageToBaseFactor: 1e-3,
    min: 0,
  },
  r_internal_ohm: {
    kind: 'number',
    label: 'Internal resistance',
    unit: 'Ω',
    min: 0,
  },
  r_10lux_ohm: {
    kind: 'number',
    label: 'Resistance at 10 lux',
    unit: 'Ω',
    min: 0,
  },
  r_dark_ohm: {
    kind: 'number',
    label: 'Dark resistance',
    unit: 'Ω',
    min: 0,
  },
  gamma: {
    kind: 'number',
    label: 'Gamma',
    unit: '',
    min: 0,
  },
  r0_ohm: {
    kind: 'number',
    label: 'Sensor R₀',
    unit: 'Ω',
    min: 0,
  },
  rl_ohm: {
    kind: 'number',
    label: 'Load resistance',
    unit: 'Ω',
    min: 0,
  },
  dry_ohm: {
    kind: 'number',
    label: 'Dry resistance',
    unit: 'Ω',
    min: 0,
  },
  wet_ohm: {
    kind: 'number',
    label: 'Wet resistance',
    unit: 'Ω',
    min: 0,
  },
  min_pulse_us: {
    kind: 'number',
    label: 'Min pulse',
    unit: 's',
    storageUnit: 'µs',
    storageToBaseFactor: 1e-6,
    min: 0,
  },
  max_pulse_us: {
    kind: 'number',
    label: 'Max pulse',
    unit: 's',
    storageUnit: 'µs',
    storageToBaseFactor: 1e-6,
    min: 0,
  },
  range_deg: {
    kind: 'number',
    label: 'Travel range',
    unit: '°',
    min: 1,
    max: 360,
  },
  angle_deg: {
    kind: 'number',
    label: 'Wiper angle',
    unit: '°',
    min: 0,
    max: 360,
  },
  hfe: {
    kind: 'number',
    label: 'Current gain (hFE)',
    unit: '',
    min: 1,
  },
  rds_on_ohm: {
    kind: 'number',
    label: 'On-resistance',
    unit: 'Ω',
    min: 0,
  },
  vgs_th: {
    kind: 'number',
    label: 'Gate threshold',
    unit: 'V',
    min: 0,
  },
  vf: {
    kind: 'number',
    label: 'Forward voltage',
    unit: 'V',
    min: 0,
  },
  coil_v: {
    kind: 'number',
    label: 'Coil voltage',
    unit: 'V',
    min: 0,
  },
  carrier_hz: {
    kind: 'number',
    label: 'Carrier frequency',
    unit: 'Hz',
    min: 1,
  },
  threshold_ppm: {
    kind: 'number',
    label: 'DO threshold',
    unit: 'ppm',
    min: 0,
    max: 10000,
  },
  // --- Water parts (Water Simulation v1) ---
  threshold_ntu: { kind: 'number', label: 'DO threshold', unit: 'NTU', min: 0, max: 3000 },
  contact: {
    kind: 'choice',
    label: 'Contact',
    options: [
      { value: 'normally_open', label: 'Closes when the water reaches it' },
      { value: 'normally_closed', label: 'Opens when the water reaches it' },
    ],
  },
  strip_m: { kind: 'read-only', label: 'Strip length', unit: 'm' },
  pulses_per_l: { kind: 'number', label: 'Pulses per litre', unit: '', min: 1 },
  min_flow_lpm: { kind: 'read-only', label: 'Lowest flow', unit: 'L/min' },
  max_flow_lpm: { kind: 'read-only', label: 'Highest flow', unit: 'L/min' },
  ec_max_ms_cm: { kind: 'read-only', label: 'Highest conductivity', unit: 'mS/cm' },
  range_m: {
    kind: 'number',
    label: 'Detection range',
    unit: 'm',
    min: 0,
  },
  range_min_m: {
    kind: 'number',
    label: 'Min range',
    unit: 'm',
    min: 0,
  },
  range_max_m: {
    kind: 'number',
    label: 'Max range',
    unit: 'm',
    min: 0,
  },
  range_mm: {
    kind: 'number',
    label: 'Read range',
    unit: 'm',
    storageUnit: 'mm',
    storageToBaseFactor: 1e-3,
    min: 0,
  },
  beam_deg: {
    kind: 'number',
    label: 'Beam angle',
    unit: '°',
    min: 0,
    max: 360,
  },

  // --- Read-only hardware facts & ratings ---
  model: { kind: 'read-only', label: 'Model' },
  chip: { kind: 'read-only', label: 'Chip' },
  sd_slot: { kind: 'read-only', label: 'SD card slot' },
  package: { kind: 'read-only', label: 'Package' },
  rating: { kind: 'read-only', label: 'Rating' },
  voltage_max: { kind: 'read-only', label: 'Max voltage', unit: 'V' },
  vce_max: { kind: 'read-only', label: 'Max Vce', unit: 'V' },
  vds_max: { kind: 'read-only', label: 'Max Vds', unit: 'V' },
  ic_max_a: { kind: 'read-only', label: 'Max collector current', unit: 'A' },
  max_current_a: { kind: 'read-only', label: 'Max current', unit: 'A' },
  i_max_a: { kind: 'read-only', label: 'Max current', unit: 'A' },
  iout_max_a: { kind: 'read-only', label: 'Max output current', unit: 'A' },
  contact_a: { kind: 'read-only', label: 'Contact rating', unit: 'A' },
  current_a: { kind: 'read-only', label: 'Current draw', unit: 'A' },
  stall_a: { kind: 'read-only', label: 'Stall current', unit: 'A' },
  drop_v: { kind: 'read-only', label: 'Voltage drop', unit: 'V' },
  pressure_hpa: { kind: 'read-only', label: 'Air pressure', unit: 'hPa' },
  ladder_pullup_ohm: { kind: 'read-only', label: 'Key ladder pull-up', unit: 'Ω' },
  ladder_ohm: { kind: 'read-only', label: 'Key ladder resistors' },
  dropout_v: { kind: 'read-only', label: 'Dropout voltage', unit: 'V' },
  efficiency: { kind: 'read-only', label: 'Efficiency', unit: '%', storageToBaseFactor: 100 },
  vin_min: { kind: 'read-only', label: 'Min input voltage', unit: 'V' },
  vin_max: { kind: 'read-only', label: 'Max input voltage', unit: 'V' },
  v_empty: { kind: 'read-only', label: 'Empty voltage', unit: 'V' },
  v_full: { kind: 'read-only', label: 'Full voltage', unit: 'V' },
  heater_v: { kind: 'read-only', label: 'Heater voltage', unit: 'V' },
  vin_range: { kind: 'read-only', label: 'Input voltage', unit: 'V' },
  vout_range: { kind: 'read-only', label: 'Output voltage range', unit: 'V' },
  vs_range: { kind: 'read-only', label: 'Supply voltage', unit: 'V' },
  vcc_range: { kind: 'read-only', label: 'Supply voltage', unit: 'V' },
  t_pd_ns: { kind: 'read-only', label: 'Propagation delay', unit: 'ns' },
  temp_range: { kind: 'read-only', label: 'Temperature range', unit: '°C' },
  humidity_range: { kind: 'read-only', label: 'Humidity range', unit: '%' },
  outputs: { kind: 'read-only', label: 'Output rails', unit: 'V' },

  // Board / MCU hardware facts
  mcu: { kind: 'read-only', label: 'MCU' },
  family: { kind: 'read-only', label: 'Family' },
  regulator: { kind: 'read-only', label: 'Regulates the input to 5 V and 3.3 V rails' },
  clock_hz: { kind: 'read-only', label: 'Clock', unit: 'Hz' },
  logic_v: { kind: 'read-only', label: 'Logic level', unit: 'V' },
  flash_mb: { kind: 'read-only', label: 'Flash', unit: 'MB' },
  ram_gb: { kind: 'read-only', label: 'RAM', unit: 'GB' },
  builtin_led: { kind: 'read-only', label: 'Built-in LED' },
  usb_out_pins: { kind: 'read-only', label: 'Pins fed from USB' },
  // --- Camera modules (9.1, ADR-095) ---
  sensor: { kind: 'read-only', label: 'Image sensor' },
  picture_source: {
    kind: 'choice',
    label: 'Picture source',
    options: [
      { value: 'scene', label: '3D scene' },
      { value: 'webcam', label: 'Webcam' },
      { value: 'file', label: 'Image or video file' },
    ],
  },
  fov_deg: { kind: 'number', label: 'Field of view', unit: '°', min: 20, max: 120 },
  resolution: {
    kind: 'choice',
    label: 'Default picture size',
    options: OV2640.modes
      .filter((m) => m.width >= 320)
      .map((m) => ({ value: m.id, label: `${m.id} (${m.width}x${m.height})` })),
  },
  camera_mode: {
    kind: 'choice',
    label: 'Camera mode',
    options: [IMX219, IMX708]
      .flatMap((s) => s.modes)
      .map((m) => ({ value: m.id, label: `${m.width}x${m.height} @ ${m.fps} fps` })),
  },
  wifi: { kind: 'read-only', label: 'Wi-Fi' },
  bluetooth: { kind: 'read-only', label: 'Bluetooth' },
  soc: { kind: 'read-only', label: 'SoC' },
  cpu: { kind: 'read-only', label: 'CPU' },
  os: { kind: 'read-only', label: 'OS' },
  gpio_header: { kind: 'read-only', label: 'GPIO header' },
  usb2: { kind: 'read-only', label: 'USB 2.0 ports' },
  usb3: { kind: 'read-only', label: 'USB 3.0 ports' },
  pcie: { kind: 'read-only', label: 'PCIe' },
  runtimes: { kind: 'read-only', label: 'Runtimes' },

  // Physical / protocol / display facts
  driver: { kind: 'read-only', label: 'Driver' },
  interface: { kind: 'read-only', label: 'Interface' },
  protocol: { kind: 'read-only', label: 'Protocol' },
  protocols: { kind: 'read-only', label: 'Protocols' },
  i2c_address: { kind: 'read-only', label: 'I2C address' },
  address: { kind: 'read-only', label: 'Address' },
  uid: { kind: 'read-only', label: 'Tag UID' },
  digits: { kind: 'read-only', label: 'Digits' },
  colon: { kind: 'read-only', label: 'Colon' },
  pixels: { kind: 'read-only', label: 'Pixels' },
  pitch_mm: { kind: 'read-only', label: 'LED pitch', unit: 'mm' },
  width: { kind: 'read-only', label: 'Width', unit: 'px' },
  height: { kind: 'read-only', label: 'Height', unit: 'px' },
  cols: { kind: 'read-only', label: 'Columns' },
  rows: { kind: 'read-only', label: 'Rows' },
  cells: { kind: 'read-only', label: 'Cells' },
  holes: { kind: 'read-only', label: 'Tie points' },
  rpm: { kind: 'read-only', label: 'Speed', unit: 'RPM' },
  rpm_no_load: { kind: 'read-only', label: 'No-load speed', unit: 'RPM' },
  gear_ratio: { kind: 'read-only', label: 'Gear ratio' },
  wheel_d_mm: { kind: 'read-only', label: 'Wheel diameter', unit: 'mm' },
  flow_l_per_h: { kind: 'read-only', label: 'Flow rate', unit: 'L/h' },
  lift_m: { kind: 'read-only', label: 'Max head', unit: 'm' },
  stroke_mm: { kind: 'read-only', label: 'Stroke', unit: 'mm' },
  speed_s_per_60deg: { kind: 'read-only', label: 'Speed', unit: 's/60°' },
  fail: { kind: 'read-only', label: 'Fail state' },
  internal_pairs: { kind: 'read-only', label: 'Internal pairs' },
  switch_pairs: { kind: 'read-only', label: 'Switch pairs' },
  pin_numbers: { kind: 'read-only', label: 'Pin numbering' },
  positions: { kind: 'read-only', label: 'Switch positions' },
  layout: { kind: 'read-only', label: 'Key layout' },
  keys: { kind: 'read-only', label: 'Key codes' },
  curve: { kind: 'read-only', label: 'Response curve' },
}

export const READ_ONLY_PROPERTY_KEYS: readonly string[] = Object.entries(PROPERTY_META)
  .filter(([, meta]) => meta.kind === 'read-only')
  .map(([key]) => key)
  .sort()

/** Turn an unknown snake_case property key into a readable sentence-case label. */
export function humanizePropertyKey(key: string): string {
  const spaced = key.replace(/_/g, ' ').trim()
  if (!spaced) return key
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

/**
 * Look up metadata for a `part.json` property key.
 * - Unknown keys return a plain read-only row.
 * - Value shape mismatches (e.g. object `forward_voltage` on RGB LEDs or array `range_m`)
 *   safely fall back to read-only so the UI never guesses.
 */
export function getPropertyMeta(key: string, defaultValue?: unknown): PropertyMeta {
  const meta = PROPERTY_META[key]
  if (!meta) {
    return { kind: 'read-only', label: humanizePropertyKey(key) }
  }

  if (defaultValue === undefined) return meta

  if (meta.kind === 'number' && typeof defaultValue !== 'number') {
    return { kind: 'read-only', label: meta.label, unit: meta.unit || undefined }
  }
  if (meta.kind === 'boolean' && typeof defaultValue !== 'boolean') {
    return { kind: 'read-only', label: meta.label }
  }
  if (meta.kind === 'text' && typeof defaultValue !== 'string') {
    return { kind: 'read-only', label: meta.label }
  }
  if (meta.kind === 'color' && typeof defaultValue !== 'string') {
    return { kind: 'read-only', label: meta.label }
  }
  if (
    meta.kind === 'choice' &&
    (typeof defaultValue !== 'string' || !meta.options.some((o) => o.value === defaultValue))
  ) {
    return { kind: 'read-only', label: meta.label }
  }

  return meta
}

export function getLedColorSwatch(color: unknown): LedColorSwatch | undefined {
  if (typeof color !== 'string') return undefined
  const normalized = color.trim().toLowerCase()
  return LED_COLOR_SWATCHES.find((s) => s.value === normalized)
}
