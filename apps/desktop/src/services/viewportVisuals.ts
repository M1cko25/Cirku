import type { ViewportPartItem } from '@cirku/scene'
import type { PartVisualState } from '@cirku/parts/sdk'

/** The live-state fields of a `ViewportPartItem` (what the 3D scene animates). */
export type ViewportLiveState = Pick<
  ViewportPartItem,
  | 'servoAngleDeg'
  | 'relayState'
  | 'oledState'
  | 'seg7State'
  | 'lcdState'
  | 'motorState'
  | 'solenoidState'
  | 'floatUp'
  | 'neoPixelState'
  | 'rgbState'
  | 'buzzerState'
>

/**
 * Part behaviour visual state (from the simulation snapshot) to the fields the 3D scene reads.
 * `isLive` is true while a run is on: a relay module shows its power LED then.
 */
export function viewportLiveState(
  visual: PartVisualState | undefined,
  isLive: boolean,
): ViewportLiveState {
  switch (visual?.kind) {
    case 'servo':
      return { servoAngleDeg: visual.angleDeg }
    case 'relay':
      return { relayState: { powered: isLive, energized: visual.energized } }
    case 'driver':
      // The L298N board's power LED follows its motor supply.
      return { relayState: { powered: visual.powered, energized: false } }
    case 'relay_bank':
      // The 4-relay shield: a power LED and one LED per channel (K1..K4).
      return { relayState: { powered: isLive, energized: false, channels: visual.energized } }
    case 'motor_shield':
      // The L293D shield: its power LED follows the external motor supply, like the L298N board.
      return { relayState: { powered: visual.powered, energized: false } }
    case 'oled':
      return {
        oledState: {
          width: visual.width,
          height: visual.height,
          framebuffer: visual.framebuffer,
          displayOn: visual.displayOn,
          inverted: visual.inverted,
        },
      }
    case 'seg7':
      return {
        seg7State: {
          segments: visual.segments,
          colon: visual.colon,
          brightness: visual.brightness,
          on: visual.on,
        },
      }
    case 'lcd':
      return {
        lcdState: {
          cols: visual.cols,
          rows: visual.rows,
          chars: visual.chars,
          cgram: visual.cgram,
          displayOn: visual.displayOn,
          cursorOn: visual.cursorOn,
          blinkOn: visual.blinkOn,
          cursor: visual.cursor,
          backlight: visual.backlight,
          backlightColor: visual.backlightColor,
        },
      }
    case 'motor':
      return { motorState: { speed: visual.speed } }
    case 'sensor':
      return typeof visual.readings.floating === 'boolean'
        ? { floatUp: visual.readings.floating }
        : {}
    case 'solenoid':
      return { solenoidState: { position: visual.position } }
    case 'neopixel':
      return { neoPixelState: { pixelsRgb: visual.pixelsRgb, pixelCount: visual.pixelCount } }
    case 'rgb':
      return { rgbState: { r: visual.r, g: visual.g, b: visual.b } }
    case 'buzzer':
      return {
        buzzerState: {
          active: visual.active,
          volume: visual.volume,
          frequencyHz: visual.frequencyHz,
        },
      }
    default:
      return {}
  }
}
