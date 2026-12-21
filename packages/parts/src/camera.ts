/**
 * Camera modules and the frame pipeline's shared types (9.1, ADR-095). Pure data and interfaces, no
 * Vite, no DOM: the scene layer renders frames (WebGL), the emulator layer consumes them, headless
 * tests use a software source. Nothing here depends on how a frame was made.
 *
 * Pipeline: `CameraFrameSource.capture()` (scene render, test pattern, later webcam/file) ->
 * `CameraImage` (RGBA pixels or a JPEG) -> the emulator layer (ESP32 `esp_camera_fb_get`, later
 * picamera2). The source is synchronous so a guest's system call can answer at a definite
 * simulated time; the WebGL renderer fills a `CameraFrameMailbox` from outside the simulation.
 */

export interface CameraMode {
  readonly id: string
  readonly width: number
  readonly height: number
  /** Frames per second the sensor delivers at this mode. */
  readonly fps: number
}

export interface CameraSensorSpec {
  readonly id: string
  readonly label: string
  /** Horizontal field of view of the stock lens, degrees. */
  readonly defaultFovDeg: number
  readonly modes: readonly CameraMode[]
  readonly defaultMode: string
}

/**
 * OV2640 (ESP32-CAM). `modes` are the esp32-camera `FRAMESIZE_*` sizes the sensor supports, in the
 * library's enum order, so a mode's index is the `framesize_t` value (`FRAMESIZE_QVGA` = 5,
 * `FRAMESIZE_UXGA` = 13). fps follows the sensor's usual 20 MHz XCLK, JPEG output.
 */
export const OV2640: CameraSensorSpec = {
  id: 'ov2640',
  label: 'OV2640 (2 MP)',
  defaultFovDeg: 55,
  defaultMode: 'VGA',
  modes: [
    { id: '96X96', width: 96, height: 96, fps: 30 },
    { id: 'QQVGA', width: 160, height: 120, fps: 30 },
    { id: 'QCIF', width: 176, height: 144, fps: 30 },
    { id: 'HQVGA', width: 240, height: 176, fps: 30 },
    { id: '240X240', width: 240, height: 240, fps: 30 },
    { id: 'QVGA', width: 320, height: 240, fps: 30 },
    { id: 'CIF', width: 400, height: 296, fps: 30 },
    { id: 'HVGA', width: 480, height: 320, fps: 25 },
    { id: 'VGA', width: 640, height: 480, fps: 25 },
    { id: 'SVGA', width: 800, height: 600, fps: 20 },
    { id: 'XGA', width: 1024, height: 768, fps: 15 },
    { id: 'HD', width: 1280, height: 720, fps: 12 },
    { id: 'SXGA', width: 1280, height: 1024, fps: 10 },
    { id: 'UXGA', width: 1600, height: 1200, fps: 8 },
  ],
}

/** Raspberry Pi Camera Module v2 (IMX219, 8 MP): 62.2 degrees horizontal. */
export const IMX219: CameraSensorSpec = {
  id: 'imx219',
  label: 'Camera Module v2 (IMX219, 8 MP)',
  defaultFovDeg: 62.2,
  defaultMode: '1920x1080',
  modes: [
    { id: '640x480', width: 640, height: 480, fps: 90 },
    { id: '1640x1232', width: 1640, height: 1232, fps: 40 },
    { id: '1920x1080', width: 1920, height: 1080, fps: 30 },
    { id: '3280x2464', width: 3280, height: 2464, fps: 15 },
  ],
}

/** Raspberry Pi Camera Module 3 (IMX708, 12 MP): 66 degrees horizontal (standard lens). */
export const IMX708: CameraSensorSpec = {
  id: 'imx708',
  label: 'Camera Module 3 (IMX708, 12 MP)',
  defaultFovDeg: 66,
  defaultMode: '2304x1296',
  modes: [
    { id: '1536x864', width: 1536, height: 864, fps: 120 },
    { id: '2304x1296', width: 2304, height: 1296, fps: 56 },
    { id: '4608x2592', width: 4608, height: 2592, fps: 14 },
  ],
}

export const CAMERA_SENSORS: Readonly<Record<string, CameraSensorSpec>> = {
  ov2640: OV2640,
  imx219: IMX219,
  imx708: IMX708,
}

export function getCameraSensor(id: string): CameraSensorSpec | undefined {
  return CAMERA_SENSORS[id]
}

/** A mode by id (case-insensitive), or the sensor's default mode. */
export function resolveCameraMode(sensor: CameraSensorSpec, id: unknown): CameraMode {
  const wanted = typeof id === 'string' ? id.toLowerCase() : ''
  return (
    sensor.modes.find((m) => m.id.toLowerCase() === wanted) ??
    sensor.modes.find((m) => m.id === sensor.defaultMode) ??
    sensor.modes[0]!
  )
}

/** Where a camera's lens sits on the part and where it looks (part-local, metres; +Z is the part's front). */
export interface PartCameraSpec {
  readonly sensor: string
  readonly lens: {
    readonly position: readonly [number, number, number]
    /** Unit vector the lens looks along, part-local. */
    readonly direction: readonly [number, number, number]
    /** Unit vector that is "up" in the picture, part-local. */
    readonly up?: readonly [number, number, number]
  }
}

/** Pixels the emulator layer receives: raw RGBA (row-major, top row first) or a finished JPEG. */
export type CameraImage =
  | {
      readonly kind: 'rgba'
      readonly width: number
      readonly height: number
      readonly data: Uint8Array | Uint8ClampedArray
    }
  | { readonly kind: 'jpeg'; readonly width: number; readonly height: number; readonly data: Uint8Array }

export interface CameraFrameRequest {
  /** The camera part's id in the project. */
  readonly cameraId: string
  /** Size the firmware asked for (`FRAMESIZE_*`, `camera.resolution`). */
  readonly width: number
  readonly height: number
  /** Simulated time of the capture, nanoseconds. */
  readonly timeNs: number
  /** Frame number since the camera started (0, 1, 2 ...). */
  readonly index: number
}

export interface CameraFrameSource {
  /** Same seed and same requests give the same pixels (3D scene and test pattern: yes; webcam: no). */
  readonly deterministic: boolean
  /** Shown under the picture in the Camera panel ("3D scene", "Test pattern"). */
  readonly label: string
  /** The newest frame at `req.timeNs`, or `null` when none exists yet (firmware sees a failed capture). */
  capture(req: CameraFrameRequest): CameraImage | null
}

export type CameraGraphicsLevel = 'low' | 'medium' | 'high'

export interface CameraRenderPlan {
  readonly width: number
  readonly height: number
  /** How often the scene is rendered for this camera, frames per second. */
  readonly fps: number
}

/**
 * What the scene renderer produces for a camera: Low graphics renders smaller frames, less often
 * (the Camera panel says "Low graphics: 5 fps"); the firmware still gets its asked-for size
 * (the mailbox resamples). Medium caps the render at 800 px wide and 15 fps. Rendering only.
 */
export function cameraRenderPlan(
  level: CameraGraphicsLevel,
  mode: { readonly width: number; readonly height: number; readonly fps: number },
): CameraRenderPlan {
  const cap = level === 'low' ? { w: 320, fps: 5 } : level === 'medium' ? { w: 800, fps: 15 } : null
  if (!cap) return { width: mode.width, height: mode.height, fps: mode.fps }
  const scale = Math.min(1, cap.w / mode.width)
  return {
    width: Math.max(2, Math.round(mode.width * scale)),
    height: Math.max(2, Math.round(mode.height * scale)),
    fps: Math.min(mode.fps, cap.fps),
  }
}

/** Render settings that are fixed so the same seed gives the same frames (9.6 groundwork). */
export const CAMERA_RENDER_SETTINGS = {
  /** No anti-aliasing, no shadows, no tone mapping, no post effects, pixel ratio 1. */
  antialias: false,
  shadows: false,
  toneMapping: 'none',
  pixelRatio: 1,
  /** sRGB output, RGBA8 target. */
  colorSpace: 'srgb',
  clearColor: 0x000000,
} as const

/** Where a camera's pictures come from (9.2): chosen per camera part (`picture_source` property). */
export type CameraPictureSource = 'scene' | 'webcam' | 'file'

export const CAMERA_PICTURE_SOURCES: readonly CameraPictureSource[] = ['scene', 'webcam', 'file']

/** The camera part's picture source; anything unknown is the 3D scene. */
export function cameraPictureSource(properties: Readonly<Record<string, unknown>>): CameraPictureSource {
  const v = properties.picture_source
  return v === 'webcam' || v === 'file' ? v : 'scene'
}

/** Short name shown in the Camera panel and in test reports. */
export function cameraSourceLabel(source: CameraPictureSource, fileName?: string): string {
  if (source === 'webcam') return 'Webcam (live, not repeatable)'
  if (source === 'file') return fileName ? `File: ${fileName} (not repeatable)` : 'Image or video file'
  return '3D scene'
}

/**
 * The 3D scene is a function of seed and simulated time; a webcam is live, and a video or image
 * file is decoded by the app's media stack on its own clock, so only the scene is repeatable (9.6).
 */
export function isDeterministicPictureSource(source: CameraPictureSource): boolean {
  return source === 'scene'
}

/** Message the Camera panel shows when the user refused (or has no) webcam and the scene is used (section C). */
export const WEBCAM_FALLBACK_MESSAGE =
  'Webcam permission was refused (or no webcam was found). Showing the 3D scene instead.'
