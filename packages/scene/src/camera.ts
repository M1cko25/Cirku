import type { PartControl } from '@cirku/parts/sdk'
import type { ViewportKnob } from './partControls'
import { SCENE_DEFAULTS } from './defaults'
import type { WireEndType } from './wireGeometry'
import type { WireBendCorner } from './wireLayout'

export type Vec3 = [number, number, number]
export type SceneCameraPreset = 'orbit' | 'top' | 'front'

export interface SceneCameraPose {
  preset: SceneCameraPreset
  position: Vec3
  target: Vec3
}

export type ViewportCameraRequest =
  | { kind: 'preset'; preset: SceneCameraPreset; seq: number }
  | { kind: 'focus'; target: Vec3; distanceM?: number; seq: number }
  | { kind: 'home'; seq: number }

/**
 * `view` is for read-only viewers (the web viewer): left-drag orbits, a click selects, no box select.
 */
export type ViewportToolMode = 'hand' | 'select' | 'move' | 'rotate' | 'wire' | 'view'

export type WireVisualStyle = 'curved' | 'straight' | 'bent'

export interface ViewportPinHighlight {
  partInstanceId: string
  pinId: string
}

export interface ViewportWireItem {
  id: string
  from: { partInstanceId: string; pinId: string }
  to: { partInstanceId: string; pinId: string }
  color: string
  style: WireVisualStyle
  bends3d: readonly Vec3[]
  /** Jumper end types; omitted = picked from what the end plugs into. */
  endA?: WireEndType
  endB?: WireEndType
  /** Bent wires: which way each corner turns; omitted = auto. */
  bendCorner?: WireBendCorner
}

export interface ViewportDraftWire {
  from: { partInstanceId: string; pinId: string }
  bends3d: readonly Vec3[]
  color: string
}

export interface ViewportPinPick {
  partInstanceId: string
  pinId: string
  worldPos: Vec3
  screenX: number
  screenY: number
}

export interface ViewportBoardLedState {
  power: boolean
  l13: number
  tx: boolean
  rx: boolean
}

export interface ViewportRelayVisualState {
  powered: boolean
  energized: boolean
  /** A relay bank (4-relay shield): one entry per channel, K1 first; lights `light_k1`..`light_k4`. */
  channels?: readonly boolean[]
}

export interface ViewportOledVisualState {
  width: number
  height: number
  framebuffer: Uint8Array
  displayOn: boolean
  inverted: boolean
}

/** 7-segment display: lit segments per digit (`bit 0 = a ... bit 6 = g, bit 7 = dp`), colon, brightness. */
export interface ViewportSeg7VisualState {
  segments: Uint8Array
  colon: boolean
  brightness: number
  on: boolean
}

/** HD44780 character LCD: visible characters, custom glyphs, cursor and backlight. */
export interface ViewportLcdVisualState {
  cols: number
  rows: number
  chars: Uint8Array
  cgram: Uint8Array
  displayOn: boolean
  cursorOn: boolean
  blinkOn: boolean
  cursor: { col: number; row: number } | null
  backlight: boolean
  backlightColor: string
  /** Contrast screw, `0..1`: text fades out below 0.4, all the pixels show above 0.6. */
  contrast?: number
}

/** Spinning part (fan, motor, wheel): speed as a signed fraction of the rated speed. */
export interface ViewportMotorVisualState {
  speed: number
}

/** RGB LED die brightness in `[0, 1]` per colour. */
export interface ViewportRgbVisualState {
  r: number
  g: number
  b: number
}

/** Buzzer sounding state (rings above the part while it sounds). */
export interface ViewportBuzzerVisualState {
  active: boolean
  volume: number
  frequencyHz: number
}

/** Solenoid latch travel in `[0, 1]` (0 = extended, 1 = fully retracted). */
export interface ViewportSolenoidVisualState {
  position: number
}

export interface ViewportNeoPixelVisualState {
  pixelsRgb: Uint8Array
  pixelCount: number
}

/** Front panel of a bench power supply (`bench_psu`, step 3.11). */
export interface ViewportBenchSupplyState {
  /** 7-segment text for the V display, e.g. `05.00` (live while running, set value when stopped). */
  voltageText: string
  /** 7-segment text for the A display, e.g. `1.000`. */
  currentText: string
  /** Lights CV (green) or CC (red); `null` lights neither (stopped). */
  mode: 'cv' | 'cc' | null
  outputOn: boolean
  /** Knob positions in `[0, 1]` (set value / maximum). */
  voltageKnob: number
  currentKnob: number
}

/** Interactive front-panel controls of a bench power supply. */
export type BenchSupplyControl = 'voltage' | 'current' | 'output'

export interface ViewportFloatingBadge {
  id: string
  partInstanceId: string
  pinId: string
  text: string
  tone: 'high' | 'low' | 'info' | 'error'
  /** Hover text (e.g. why a behaviour script stopped). */
  title?: string
}

export interface ViewportProjectedBadge {
  id: string
  text: string
  tone: 'high' | 'low' | 'info' | 'error'
  title?: string
  screenX: number
  screenY: number
}

/** Tooltip of the control under the pointer (viewport coordinates). */
export interface ViewportControlHover {
  label: string
  screenX: number
  screenY: number
}

export interface ViewportPartItem {
  id: string
  partId: string
  name: string
  category?: string
  modelUrl?: string
  /** Optional LED color name ('red' | 'green' | 'blue' | 'yellow' | 'white' | 'orange') for runtime lens tinting. */
  ledColor?: string
  /** Runtime LED brightness in `[0, 1]` from net solver / PWM output. */
  ledBrightness?: number
  /** Runtime onboard indicator LEDs for MCU boards (power, L13, TX, RX). */
  boardLeds?: ViewportBoardLedState
  /** Runtime servo horn angle in degrees (typically `0..180`). */
  servoAngleDeg?: number
  /** Runtime relay power/status LEDs. */
  relayState?: ViewportRelayVisualState
  /** Runtime SSD1306 OLED framebuffer state. */
  oledState?: ViewportOledVisualState
  /** Runtime 7-segment display segments. */
  seg7State?: ViewportSeg7VisualState
  /** Runtime character LCD contents. */
  lcdState?: ViewportLcdVisualState
  /** Runtime fan / motor speed. */
  motorState?: ViewportMotorVisualState
  /** Runtime RGB LED die brightness. */
  rgbState?: ViewportRgbVisualState
  /** Runtime buzzer state. */
  buzzerState?: ViewportBuzzerVisualState
  /** Runtime solenoid latch position. */
  solenoidState?: ViewportSolenoidVisualState
  /** Float switch: whether the water carries the float. */
  floatUp?: boolean
  /** Runtime NeoPixel per-pixel RGB buffer. */
  neoPixelState?: ViewportNeoPixelVisualState
  /** Runtime tactile push-button pressed state. */
  pressed?: boolean
  /** Runtime potentiometer wiper ratio in `[0, 1]`. */
  potRatio?: number
  /** Runtime SPDT switch position (`0` = COM-A, `1` = COM-B). */
  switchPosition?: 0 | 1
  /** Runtime 4-way DIP switch ON/OFF states. */
  dipState?: readonly boolean[]
  /** Runtime pressed key labels on a matrix keypad (`keypad_4x4`). */
  pressedKeypadKeys?: readonly string[]
  /** Runtime capacitive touch sensor (`touch_ttp223`) output LED lit state. */
  touchLit?: boolean
  /** Runtime pressed key label on an IR remote (`ir_remote_21`). */
  pressedIrKey?: string | null
  /** Library part whose live controls it has: itself, or the original of a user's copy. */
  controlPartId?: string
  /** Controls of a user-built part that have a place on the model. */
  controls?: readonly PartControl[]
  /** Ids of its buttons that are held and switches that are on. */
  pressedControls?: readonly string[]
  /** Onboard screws and potentiometers, turned to where they stand. */
  knobs?: readonly ViewportKnob[]
  /** Bench power supply displays, LEDs and knobs. */
  benchSupply?: ViewportBenchSupplyState
  position: Vec3
  rotation: [number, number, number, number]
  scale: number
  visible: boolean
}

/**
 * A part a board being placed could mount on (9.17). `fits`: the ghost snaps onto the header at
 * `pose` and the host outline glows orange; the other states glow red, show `tip` and place the
 * board beside the host (`besidePosition`, `besideYawRad`).
 */
export interface ViewportMountTarget {
  hostId: string
  state: 'fits' | 'wrong' | 'blocked' | 'taken'
  /** Header the board plugs into (set when `state` is `fits`). */
  header?: string
  tip?: string
  /** World pose of the mounted board (same orientation and scale as the host). */
  pose: { position: Vec3; rotation: [number, number, number, number]; scale: number }
  besidePosition: Vec3
  besideYawRad: number
}

/** What the placing ghost is over: a header it fits, or a host it does not fit. */
export interface ViewportMountHit {
  hostId: string
  state: ViewportMountTarget['state']
  header?: string
  tip?: string
}

/** A board mounted on a host: it follows the host while the host is dragged. */
export interface ViewportMountLink {
  id: string
  hostId: string
}

export interface ViewportPlacingSpec {
  partId: string
  name: string
  category?: string
  modelUrl?: string
  rotationY: number
  /** Client pointer coordinates (relative to viewport element), or null when cursor is outside. */
  pointer: { x: number; y: number } | null
  freeSnap: boolean
}

const PRESET_OFFSETS: Record<SceneCameraPreset, Vec3> = {
  orbit: [...SCENE_DEFAULTS.cameraPosition],
  // Tiny +Z offset avoids OrbitControls polar singularity at straight-down 0 rad.
  top: [0, 0.55, 0.001],
  front: [0, 0.12, 0.5],
}

export function getPresetPose(
  preset: SceneCameraPreset,
  target: Vec3 = [...SCENE_DEFAULTS.cameraTarget],
): SceneCameraPose {
  const offset = PRESET_OFFSETS[preset]
  return {
    preset,
    position: [target[0] + offset[0], target[1] + offset[1], target[2] + offset[2]],
    target: [target[0], target[1], target[2]],
  }
}

export function getHomePose(): SceneCameraPose {
  return getPresetPose('orbit', [...SCENE_DEFAULTS.cameraTarget])
}

/** Frame `target` while keeping the camera's current viewing direction. */
export function getFocusPose(
  target: Vec3,
  currentPosition: Vec3,
  currentTarget: Vec3,
  distanceM = 0.24,
): SceneCameraPose {
  const dx = currentPosition[0] - currentTarget[0]
  const dy = currentPosition[1] - currentTarget[1]
  const dz = currentPosition[2] - currentTarget[2]
  const len = Math.hypot(dx, dy, dz)

  let dir: Vec3
  if (len > 1e-4) {
    dir = [dx / len, Math.max(dy / len, 0.15), dz / len]
    const n = Math.hypot(dir[0], dir[1], dir[2])
    dir = [dir[0] / n, dir[1] / n, dir[2] / n]
  } else {
    const [ox, oy, oz] = PRESET_OFFSETS.orbit
    const olen = Math.hypot(ox, oy, oz)
    dir = [ox / olen, oy / olen, oz / olen]
  }

  return {
    preset: 'orbit',
    position: [
      target[0] + dir[0] * distanceM,
      target[1] + dir[1] * distanceM,
      target[2] + dir[2] * distanceM,
    ],
    target: [target[0], target[1], target[2]],
  }
}

export function easeOutCubic(t: number): number {
  const clamped = Math.min(1, Math.max(0, t))
  return 1 - (1 - clamped) ** 3
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

export function roundVec3(v: Vec3): Vec3 {
  return [
    Math.round(v[0] * 10000) / 10000,
    Math.round(v[1] * 10000) / 10000,
    Math.round(v[2] * 10000) / 10000,
  ]
}

/** The beam of the selected obstacle sensor, drawn from its lens to what it hits. */
export interface ViewportSensorBeam {
  partId: string
  origin: Vec3
  direction: Vec3
  lengthM: number
  /** Something is in front: the beam turns red. */
  hit: boolean
}

/** A camera part in the scene (9.2, 9.5): where its lens is and what it renders. */
export interface ViewportCameraItem {
  /** The camera part's id. */
  id: string
  spec: import('@cirku/parts/camera').PartCameraSpec
  placement: {
    position: readonly [number, number, number]
    rotation: readonly [number, number, number, number]
    scale: number
  }
  /** Horizontal field of view, degrees. */
  fovDeg: number
  /** Picture size and sensor frame rate of the camera's current mode. */
  mode: { width: number; height: number; fps: number }
  /**
   * The viewport renders this camera on its own clock for the Camera panel (the panel is showing
   * it, 3D-scene source). Frames the firmware asks for are rendered on request regardless.
   */
  preview: boolean
}

/** A render the simulation asked for (lockstep, 9.6): the picture for a camera at a simulated time. */
export interface ViewportCameraRequest3D {
  cameraId: string
  width: number
  height: number
  timeNs: number
}
