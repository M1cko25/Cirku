import type { CameraPictureSource } from '@cirku/parts/camera'

/** A camera part of the project as the Camera panel and the viewport see it (9.2, 9.5). */
export interface CameraListItem {
  id: string
  name: string
  partId: string
  sensorId: string
  source: CameraPictureSource
  /** Horizontal field of view, degrees. */
  fovDeg: number
  /** Picture size and sensor frame rate of the camera's current mode. */
  mode: { width: number; height: number; fps: number }
  /** The Pi (or base board) this camera is mounted on, if any. */
  hostName?: string
}

/** The newest picture of a camera: RGBA pixels, top row first. */
export interface CameraLiveFrame {
  width: number
  height: number
  data: Uint8ClampedArray
  /** Frames received so far (for fps and "no new frame" checks). */
  seq: number
}
