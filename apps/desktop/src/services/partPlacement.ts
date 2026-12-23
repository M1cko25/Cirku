import type { PartInstance, Transform } from '@cirku/project-format'
import { ghostPoseToTransform, type Vec3 } from '@cirku/scene'
import { getCatalogPart } from '@/services/partsCatalog'

/** Concise base labels used when generating sequential placed-part names ("LED 1", "Uno 1", ...). */
const BASE_NAME_OVERRIDES: Readonly<Record<string, string>> = {
  led_5mm: 'LED',
  led_3mm: 'LED',
  rgb_led_ca: 'RGB LED',
  rgb_led_cc: 'RGB LED',
  uno: 'Uno',
  mega2560: 'Mega 2560',
  nano: 'Nano',
  pro_mini: 'Pro Mini',
  pico: 'Pico',
  pico_w: 'Pico W',
  pi4b: 'Pi 4 B',
  pi5: 'Pi 5',
  esp01: 'ESP-01',
  esp32_devkit_v1: 'ESP32',
  esp32_cam: 'ESP32-CAM',
  picam_v2: 'Pi Camera',
  picam_v3: 'Pi Camera',
  esp8266_nodemcu: 'ESP8266',
  dht11: 'DHT11',
  dht22: 'DHT22',
  pir_hcsr501: 'PIR',
  ultrasonic_hcsr04: 'HC-SR04',
  ldr: 'LDR',
  ldr_module: 'LDR Module',
  mq135: 'MQ-135',
  mq2: 'MQ-2',
  flame_sensor: 'Flame Sensor',
  water_level_sensor: 'Water Level',
  float_switch: 'Float Switch',
  rain_sensor: 'Rain Sensor',
  water_valve_12v: 'Valve',
  water_flow_sensor: 'Flow Sensor',
  turbidity_sensor: 'Turbidity',
  salinity_sensor: 'Salinity',
  rfid_rc522: 'RC522',
  breadboard_170: 'Breadboard',
  breadboard_400: 'Breadboard',
  breadboard_830: 'Breadboard',
  resistor: 'Resistor',
  servo_sg90: 'Servo',
  buzzer_active: 'Buzzer',
  buzzer_passive: 'Buzzer',
  oled_096_i2c: 'OLED',
  lcd_1602: 'LCD 16x2',
  lcd_1602_i2c: 'LCD 16x2',
  relay_1ch: 'Relay',
  button_6x6: 'Button',
  button_12x12: 'Button',
  pot_rotary_10k: 'Potentiometer',
  pot_trimmer_10k: 'Trimmer',
  switch_toggle: 'Toggle Switch',
  switch_slide: 'Slide Switch',
  dip_switch_4: 'DIP Switch',
  touch_ttp223: 'Touch Sensor',
  keypad_4x4: 'Keypad',
  ir_remote_21: 'IR Remote',
}

/** Derive a concise base label for a part type (e.g. "LED", "DHT22", "Uno"). */
export function getPartBaseLabel(partId: string, fallbackName?: string): string {
  const override = BASE_NAME_OVERRIDES[partId]
  if (override) return override

  const raw = fallbackName ?? getCatalogPart(partId)?.displayName ?? partId
  const stripped = raw
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+compatible\b/gi, '')
    .trim()

  return stripped || partId
}

/**
 * Generate the next sequential instance name for a placed part (e.g. "LED 1", "LED 2").
 * Checks existing placed part names case-insensitively to avoid collisions.
 */
export function generateNextPartName(
  partId: string,
  existingParts: readonly Pick<PartInstance, 'name'>[],
  fallbackName?: string,
): string {
  const base = getPartBaseLabel(partId, fallbackName)
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`^${escaped}\\s+(\\d+)$`, 'i')

  let maxNum = 0
  const takenLower = new Set<string>()

  for (const part of existingParts) {
    const trimmed = part.name.trim()
    takenLower.add(trimmed.toLowerCase())
    const match = pattern.exec(trimmed)
    if (match?.[1]) {
      const n = Number.parseInt(match[1], 10)
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n
      }
    }
  }

  let candidateNum = maxNum + 1
  while (takenLower.has(`${base} ${candidateNum}`.toLowerCase())) {
    candidateNum++
  }
  return `${base} ${candidateNum}`
}

/** Build an `add_part` command payload from a ghost landing pose. */
export function createAddPartPayload(options: {
  partId: string
  existingParts: readonly Pick<PartInstance, 'name'>[]
  position: Vec3
  yawRad: number
  /** Wins over `yawRad`: a part the sensor holder of a tank turns downwards. */
  rotation?: Transform['rotation']
  id?: string
  fallbackName?: string
}): { id: string; partId: string; name: string; transform: Transform } {
  const id = options.id ?? crypto.randomUUID()
  const name = generateNextPartName(options.partId, options.existingParts, options.fallbackName)
  const transform = ghostPoseToTransform(options.position, options.yawRad, 1)
  if (options.rotation) transform.rotation = [...options.rotation]
  return {
    id,
    partId: options.partId,
    name,
    transform,
  }
}

export const DUPLICATE_OFFSET_M = 0.02

/**
 * Generate the next sequential name for a duplicated part ("LED 1" -> "LED 2",
 * "Status LED" -> "Status LED 2"), avoiding case-insensitive collisions.
 */
export function generateDuplicatePartName(
  sourceName: string,
  existingParts: readonly Pick<PartInstance, 'name'>[],
): string {
  const trimmedSource = sourceName.trim()
  const stripped = trimmedSource.replace(/\s+\d+$/, '').trim()
  const base = stripped || trimmedSource || 'Part'
  const escaped = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`^${escaped}\\s+(\\d+)$`, 'i')

  let maxNum = 1
  const takenLower = new Set<string>()
  for (const part of existingParts) {
    const trimmed = part.name.trim()
    takenLower.add(trimmed.toLowerCase())
    const match = pattern.exec(trimmed)
    if (match?.[1]) {
      const n = Number.parseInt(match[1], 10)
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n
      }
    }
  }

  let candidateNum = maxNum + 1
  while (takenLower.has(`${base} ${candidateNum}`.toLowerCase())) {
    candidateNum++
  }
  return `${base} ${candidateNum}`
}

/** Build a `duplicate_part` command payload placing a copy 2 cm to the side. */
export function createDuplicatePartPayload(options: {
  source: Pick<PartInstance, 'id' | 'name' | 'transform'>
  existingParts: readonly Pick<PartInstance, 'name'>[]
  newId?: string
}): { sourceId: string; newId: string; name: string; transform: Transform } {
  const newId = options.newId ?? crypto.randomUUID()
  const name = generateDuplicatePartName(options.source.name, options.existingParts)
  const [x, y, z] = options.source.transform.position
  const transform: Transform = {
    position: [Math.round((x + DUPLICATE_OFFSET_M) * 1_000_000) / 1_000_000, y, z],
    rotation: [...options.source.transform.rotation] as [number, number, number, number],
    scale: options.source.transform.scale,
  }
  return {
    sourceId: options.source.id,
    newId,
    name,
    transform,
  }
}
