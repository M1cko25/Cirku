import type {
  DigitalEdgeEvent,
  PartBehaviourModule,
  PartBehaviourOutputs,
  PinElectricalState,
} from '../sdk'

/** Threshold separating WS2812B logic `0` (~350–400 ns HIGH) from logic `1` (~700–900 ns HIGH). */
export const WS2812_BIT_THRESHOLD_NS = 550n
/** Minimum LOW reset pulse duration to latch received WS2812B pixel bytes (50 µs). */
export const WS2812_RESET_LATCH_NS = 50_000n

export type NeoPixelColorOrder = 'GRB' | 'RGB' | 'GRBW'

function isPowered(
  vcc: PinElectricalState | undefined,
  gnd: PinElectricalState | undefined,
): boolean {
  const vccOk = vcc ? (vcc.voltage !== null ? vcc.voltage >= 3.0 : vcc.digital === true) : false
  const gndOk = gnd ? gnd.level === 'low' || gnd.digital === false : false
  return vccOk && gndOk
}

function parseColorOrder(raw: unknown): NeoPixelColorOrder {
  const s = String(raw ?? 'GRB').toUpperCase()
  if (s === 'RGB' || s === 'GRBW') return s
  return 'GRB'
}

/**
 * Helper for tests: encode an array of `[r, g, b]` pixels into exact WS2812B 800 kHz bit-timing
 * `DigitalEdgeEvent` transitions followed by a latch reset gap.
 */
export function encodeWs2812Edges(
  pinId: string,
  startNs: bigint,
  pixels: readonly (readonly [number, number, number])[],
  order: NeoPixelColorOrder = 'GRB',
): { edges: DigitalEdgeEvent[]; latchAtNs: bigint } {
  const edges: DigitalEdgeEvent[] = []
  let t = startNs
  for (const [r, g, b] of pixels) {
    const wireBytes =
      order === 'RGB'
        ? [r & 0xff, g & 0xff, b & 0xff]
        : order === 'GRBW'
          ? [g & 0xff, r & 0xff, b & 0xff, 0]
          : [g & 0xff, r & 0xff, b & 0xff]
    for (const byte of wireBytes) {
      for (let bit = 7; bit >= 0; bit--) {
        const isOne = ((byte >> bit) & 1) === 1
        const highNs = isOne ? 800n : 400n
        const lowNs = isOne ? 450n : 850n
        edges.push({ pinId, timeNs: t, level: true, mode: 'output_high' })
        t += highNs
        edges.push({ pinId, timeNs: t, level: false, mode: 'output_low' })
        t += lowNs
      }
    }
  }
  return { edges, latchAtNs: t + WS2812_RESET_LATCH_NS + 1_000n }
}

/**
 * Deterministic WS2812B / NeoPixel strip, stick, ring, and single LED behaviour (Part SDK v1).
 * Decodes sub-microsecond 800 kHz bit timing on `DIN` into per-LED RGB colours and latches on
 * a >= 50 µs LOW reset gap.
 */
export const neoPixelBehaviour: PartBehaviourModule = {
  partIds: ['neopixel_single', 'neopixel_strip_8', 'neopixel_stick_8', 'neopixel_ring_16'],
  fidelity: 'behavioural',
  create(ctx) {
    const defaultCount =
      ctx.partId === 'neopixel_ring_16'
        ? 16
        : ctx.partId === 'neopixel_single'
          ? 1
          : 8
    const pixelCount =
      typeof ctx.properties.pixels === 'number' && ctx.properties.pixels > 0
        ? Math.floor(ctx.properties.pixels)
        : defaultCount
    const order = parseColorOrder(ctx.properties.order)
    const bytesPerPixel = order === 'GRBW' ? 4 : 3
    const maxShiftBytes = pixelCount * bytesPerPixel

    const latchedRgb = new Uint8Array(pixelCount * 3)
    const shiftBytes = new Uint8Array(maxShiftBytes)
    let shiftByteIdx = 0
    let shiftBitCount = 0
    let currentByte = 0
    let riseNs: bigint | null = null
    let lastFallNs: bigint | null = null
    let hasUnlatchedData = false

    const latchFrame = () => {
      if (!hasUnlatchedData) return
      const receivedPixels = Math.min(pixelCount, Math.floor(shiftByteIdx / bytesPerPixel))
      for (let i = 0; i < receivedPixels; i++) {
        const base = i * bytesPerPixel
        let r: number
        let g: number
        let b: number
        if (order === 'RGB') {
          r = shiftBytes[base]!
          g = shiftBytes[base + 1]!
          b = shiftBytes[base + 2]!
        } else if (order === 'GRBW') {
          const w = shiftBytes[base + 3]!
          g = Math.min(255, shiftBytes[base]! + w)
          r = Math.min(255, shiftBytes[base + 1]! + w)
          b = Math.min(255, shiftBytes[base + 2]! + w)
        } else {
          // Standard WS2812B GRB order
          g = shiftBytes[base]!
          r = shiftBytes[base + 1]!
          b = shiftBytes[base + 2]!
        }
        latchedRgb[i * 3] = r
        latchedRgb[i * 3 + 1] = g
        latchedRgb[i * 3 + 2] = b
      }
      shiftByteIdx = 0
      shiftBitCount = 0
      currentByte = 0
      hasUnlatchedData = false
    }

    const pushBit = (bit: 0 | 1) => {
      if (shiftByteIdx >= maxShiftBytes) return
      currentByte = (currentByte << 1) | bit
      shiftBitCount++
      if (shiftBitCount === 8) {
        shiftBytes[shiftByteIdx++] = currentByte
        currentByte = 0
        shiftBitCount = 0
        hasUnlatchedData = true
      }
    }

    const resetState = () => {
      latchedRgb.fill(0)
      shiftBytes.fill(0)
      shiftByteIdx = 0
      shiftBitCount = 0
      currentByte = 0
      riseNs = null
      lastFallNs = null
      hasUnlatchedData = false
    }

    return {
      step(inputs): PartBehaviourOutputs {
        const powered = isPowered(inputs.pins.VCC, inputs.pins.GND)
        if (!powered) {
          return {
            visual: {
              kind: 'neopixel',
              pixelsRgb: new Uint8Array(pixelCount * 3),
              pixelCount,
            },
          }
        }

        for (const edge of inputs.pinEdges ?? []) {
          if (edge.pinId !== 'DIN') continue
          if (edge.level) {
            if (lastFallNs !== null && edge.timeNs - lastFallNs >= WS2812_RESET_LATCH_NS) {
              latchFrame()
            }
            riseNs = edge.timeNs
          } else {
            if (riseNs !== null) {
              const highNs = edge.timeNs - riseNs
              riseNs = null
              if (highNs >= 100n && highNs <= 2_500n) {
                pushBit(highNs >= WS2812_BIT_THRESHOLD_NS ? 1 : 0)
              }
            }
            lastFallNs = edge.timeNs
          }
        }

        // If DIN has been LOW for >= 50 µs by slice end, latch any complete frame now
        if (
          hasUnlatchedData &&
          riseNs === null &&
          lastFallNs !== null &&
          inputs.timeNs - lastFallNs >= WS2812_RESET_LATCH_NS
        ) {
          latchFrame()
        }

        return {
          visual: {
            kind: 'neopixel',
            pixelsRgb: new Uint8Array(latchedRgb),
            pixelCount,
          },
        }
      },
      reset() {
        resetState()
      },
    }
  },
}
