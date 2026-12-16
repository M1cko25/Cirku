import type {
  PartBehaviourModule,
  PartBehaviourOutputs,
  PinElectricalState,
  ScheduledPinPulse,
} from '../sdk'

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

function isPowered(
  vcc: PinElectricalState | undefined,
  gnd: PinElectricalState | undefined,
): boolean {
  const vccOk = vcc ? (vcc.voltage !== null ? vcc.voltage >= 3.0 : vcc.digital === true) : false
  const gndOk = gnd ? gnd.level === 'low' || gnd.digital === false : false
  return vccOk && gndOk
}

/**
 * Encode temperature (°C) and relative humidity (% RH) into the 5-byte (40-bit) DHT22 wire frame:
 * `[humHi, humLo, tempHi (bit7 = sign), tempLo, checksum]`.
 */
export function encodeDht22Frame(temperatureC: number, humidityPct: number): Uint8Array {
  const humTenths = clamp(Math.round(humidityPct * 10), 0, 1000)
  const clampedTemp = clamp(temperatureC, -40, 80)
  const negative = clampedTemp < 0
  const tempTenths = clamp(Math.round(Math.abs(clampedTemp) * 10), 0, 800)

  const b0 = (humTenths >> 8) & 0xff
  const b1 = humTenths & 0xff
  const b2 = ((tempTenths >> 8) & 0x7f) | (negative ? 0x80 : 0)
  const b3 = tempTenths & 0xff
  const b4 = (b0 + b1 + b2 + b3) & 0xff
  return new Uint8Array([b0, b1, b2, b3, b4])
}

/** Decode a 5-byte DHT22 frame (returns `null` if checksum mismatches). */
export function decodeDht22Frame(
  frame: Uint8Array,
): { temperatureC: number; humidityPct: number } | null {
  if (frame.length !== 5) return null
  const sum = ((frame[0]! + frame[1]! + frame[2]! + frame[3]!) & 0xff) === frame[4]!
  if (!sum) return null
  const humidityPct = ((frame[0]! << 8) | frame[1]!) / 10
  const negative = (frame[2]! & 0x80) !== 0
  const rawTemp = ((frame[2]! & 0x7f) << 8) | frame[3]!
  const temperatureC = (negative ? -rawTemp : rawTemp) / 10
  return { temperatureC, humidityPct }
}

/**
 * Encode temperature (°C) and relative humidity (% RH) into the 5-byte (40-bit) DHT11 wire frame:
 * `[humInt, humDec, tempInt, tempDec, checksum]`.
 */
export function encodeDht11Frame(temperatureC: number, humidityPct: number): Uint8Array {
  const clampedHum = clamp(humidityPct, 0, 100)
  const humInt = Math.floor(clampedHum)
  const humDec = clamp(Math.round((clampedHum - humInt) * 10), 0, 9)

  const clampedTemp = clamp(temperatureC, 0, 50)
  const tempInt = Math.floor(clampedTemp)
  const tempDec = clamp(Math.round((clampedTemp - tempInt) * 10), 0, 9)

  const b4 = (humInt + humDec + tempInt + tempDec) & 0xff
  return new Uint8Array([humInt, humDec, tempInt, tempDec, b4])
}

/** Build the exact microsecond one-wire response pulse sequence for a 5-byte DHT frame. */
export function buildDhtResponsePulses(
  startReleaseNs: bigint,
  frame: Uint8Array,
): ScheduledPinPulse[] {
  const pulses: ScheduledPinPulse[] = []
  // 30 µs bus turnaround after MCU releases DATA high
  let t = startReleaseNs + 30_000n

  // Sensor response header: 80 µs LOW, 80 µs HIGH
  pulses.push({ pinId: 'DATA', atNs: t, level: false, mode: 'output_low' })
  t += 80_000n
  pulses.push({ pinId: 'DATA', atNs: t, level: true, mode: 'output_high' })
  t += 80_000n

  // 40 data bits (MSB first): 50 µs LOW + (26 µs HIGH for 0 | 70 µs HIGH for 1)
  for (let byteIdx = 0; byteIdx < 5; byteIdx++) {
    const byte = frame[byteIdx]!
    for (let bitIdx = 7; bitIdx >= 0; bitIdx--) {
      const bit = (byte >> bitIdx) & 1
      pulses.push({ pinId: 'DATA', atNs: t, level: false, mode: 'output_low' })
      t += 50_000n
      pulses.push({ pinId: 'DATA', atNs: t, level: true, mode: 'output_high' })
      t += bit === 1 ? 70_000n : 26_000n
    }
  }

  // Final 50 µs LOW trailer, then release line HIGH
  pulses.push({ pinId: 'DATA', atNs: t, level: false, mode: 'output_low' })
  t += 50_000n
  pulses.push({ pinId: 'DATA', atNs: t, level: true, mode: 'input_pullup' })

  return pulses
}

/**
 * Deterministic DHT22 / DHT11 temperature & humidity sensor behaviour (Part SDK v1).
 * Implements the exact one-wire start-signal detection and 40-bit timing response expected by
 * the real Arduino Adafruit DHT sensor library.
 */
export const dhtBehaviour: PartBehaviourModule = {
  partIds: ['dht22', 'dht11'],
  fidelity: 'behavioural',
  create(ctx) {
    const isDht11 =
      ctx.partId === 'dht11' ||
      String(ctx.properties.model ?? '').toUpperCase() === 'DHT11'
    const minStartLowUs = isDht11 ? 5_000 : 500
    let lowStartNs: bigint | null = null
    let busyUntilNs = 0n
    let lastTempC = 0
    let lastHumPct = 0

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
        if (!powered) {
          lowStartNs = null
          return {
            visual: {
              kind: 'sensor',
              readings: {
                powered: false,
                model: isDht11 ? 'DHT11' : 'DHT22',
              },
            },
          }
        }

        lastTempC = inputs.environment.temperatureC
        lastHumPct = inputs.environment.humidityPct
        const pulses: ScheduledPinPulse[] = []

        for (const edge of inputs.pinEdges ?? []) {
          if (edge.pinId !== 'DATA') continue
          if (edge.timeNs < busyUntilNs) continue

          if (edge.mode === 'output_low' || (!edge.level && edge.mode !== 'input_pullup')) {
            if (lowStartNs === null) {
              lowStartNs = edge.timeNs
            }
          } else if (
            lowStartNs !== null &&
            (edge.mode === 'input' || edge.mode === 'input_pullup' || edge.level)
          ) {
            const lowUs = Number(edge.timeNs - lowStartNs) / 1_000
            lowStartNs = null
            if (lowUs >= minStartLowUs) {
              const frame = isDht11
                ? encodeDht11Frame(lastTempC, lastHumPct)
                : encodeDht22Frame(lastTempC, lastHumPct)
              const response = buildDhtResponsePulses(edge.timeNs, frame)
              pulses.push(...response)
              const lastPulse = response[response.length - 1]
              if (lastPulse) {
                busyUntilNs = lastPulse.atNs
              }
            }
          }
        }

        return {
          pulses: pulses.length > 0 ? pulses : undefined,
          visual: {
            kind: 'sensor',
            readings: {
              powered: true,
              model: isDht11 ? 'DHT11' : 'DHT22',
              temperatureC: Math.round(lastTempC * 10) / 10,
              humidityPct: Math.round(lastHumPct * 10) / 10,
            },
          },
        }
      },
      reset() {
        lowStartNs = null
        busyUntilNs = 0n
        lastTempC = 0
        lastHumPct = 0
      },
    }
  },
}
