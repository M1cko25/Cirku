import { describe, expect, it } from 'vitest'
import type { PartVisualState } from '@cirku/parts/sdk'
import { viewportLiveState } from './viewportVisuals'

const v = (x: unknown) => x as PartVisualState

describe('viewportLiveState', () => {
  it('maps every output visual kind to the field the scene reads', () => {
    expect(viewportLiveState(v({ kind: 'servo', angleDeg: 90 }), true)).toEqual({
      servoAngleDeg: 90,
    })
    expect(viewportLiveState(v({ kind: 'relay', energized: true }), true)).toEqual({
      relayState: { powered: true, energized: true },
    })
    expect(
      viewportLiveState(v({ kind: 'driver', powered: true, channelA: {}, channelB: {} }), false),
    ).toEqual({
      relayState: { powered: true, energized: false },
    })
    expect(viewportLiveState(v({ kind: 'motor', speed: 0.5 }), true)).toEqual({
      motorState: { speed: 0.5 },
    })
    expect(viewportLiveState(v({ kind: 'solenoid', position: 1 }), true)).toEqual({
      solenoidState: { position: 1 },
    })
    expect(viewportLiveState(v({ kind: 'rgb', r: 1, g: 0.5, b: 0 }), true)).toEqual({
      rgbState: { r: 1, g: 0.5, b: 0 },
    })
    expect(
      viewportLiveState(v({ kind: 'buzzer', active: true, volume: 0.7, frequencyHz: 440 }), true),
    ).toEqual({ buzzerState: { active: true, volume: 0.7, frequencyHz: 440 } })
    const px = new Uint8Array(48)
    expect(viewportLiveState(v({ kind: 'neopixel', pixelsRgb: px, pixelCount: 16 }), true)).toEqual(
      {
        neoPixelState: { pixelsRgb: px, pixelCount: 16 },
      },
    )
    expect(viewportLiveState(undefined, true)).toEqual({})
  })

  it('lights one LED per relay of the 4-relay shield and the motor shield power LED', () => {
    expect(
      viewportLiveState(v({ kind: 'relay_bank', energized: [true, false, false, true] }), true),
    ).toEqual({
      relayState: { powered: true, energized: false, channels: [true, false, false, true] },
    })
    expect(
      viewportLiveState(
        v({
          kind: 'motor_shield',
          powered: true,
          register: 0,
          motors: ['coast', 'coast', 'coast', 'coast'],
        }),
        true,
      ),
    ).toEqual({ relayState: { powered: true, energized: false } })
  })
})
