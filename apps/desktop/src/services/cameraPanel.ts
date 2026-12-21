import {
  CAMERA_SENSORS,
  OV2640,
  cameraPictureSource,
  cameraRenderPlan,
  cameraSourceLabel,
  getCameraSensor,
  resolveCameraMode,
  type CameraGraphicsLevel,
  type CameraPictureSource,
} from '@cirku/parts/camera'
import type { PartManifest } from '@cirku/parts'
import type { PartInstance } from '@cirku/project-format'
import type { CameraListItem, CameraLiveFrame } from '@/types/camera'

/**
 * Pure helpers of the Camera panel and the viewport's camera items (Phase 9 UI v1, section C).
 * No Vue, no DOM: tested directly.
 */

/** Camera parts of the project, in project order, with their picture source, field of view and mode. */
export function listProjectCameras(
  parts: readonly PartInstance[],
  catalog: ReadonlyMap<string, PartManifest>,
): CameraListItem[] {
  const out: CameraListItem[] = []
  for (const part of parts) {
    const manifest = catalog.get(part.partId)
    const spec = manifest?.camera
    if (!manifest || !spec) continue
    const sensor = getCameraSensor(spec.sensor) ?? OV2640
    const props = { ...(manifest.properties ?? {}), ...part.properties } as Record<string, unknown>
    const modeId = sensor.id === OV2640.id ? props.resolution : props.camera_mode
    const mode = resolveCameraMode(sensor, modeId)
    const fov = Number(props.fov_deg)
    const host = part.mount ? parts.find((p) => p.id === part.mount!.hostId) : undefined
    out.push({
      id: part.id,
      name: part.name,
      partId: part.partId,
      sensorId: sensor.id,
      source: cameraPictureSource(props),
      fovDeg: Number.isFinite(fov) && fov > 0 ? fov : sensor.defaultFovDeg,
      mode: { width: mode.width, height: mode.height, fps: mode.fps },
      ...(host ? { hostName: host.name } : {}),
    })
  }
  return out
}

export const KNOWN_CAMERA_SENSOR_IDS = Object.keys(CAMERA_SENSORS)

/** "Low graphics: 5 fps" when the level caps this camera's preview, else null (section C). */
export function lowGraphicsNote(
  level: CameraGraphicsLevel,
  mode: { width: number; height: number; fps: number },
): string | null {
  if (level !== 'low') return null
  return `Low graphics: ${cameraRenderPlan('low', mode).fps} fps`
}

/** The line under the picture: "640 x 480 · 25 fps · 3D scene" (section C). */
export function cameraInfoLine(
  frame: Pick<CameraLiveFrame, 'width' | 'height'> | null,
  fps: number | null,
  source: CameraPictureSource,
  fileName?: string,
): string {
  const size = frame ? `${frame.width} x ${frame.height}` : '— x —'
  const rate = fps === null ? '— fps' : `${Math.round(fps)} fps`
  return `${size} · ${rate} · ${cameraSourceLabel(source, fileName)}`
}

/** Measured frames per second from a sliding window of arrival times (ms). */
export class FpsMeter {
  readonly #times: number[] = []
  constructor(private readonly windowMs = 2000) {}
  tick(nowMs: number): void {
    this.#times.push(nowMs)
    while (this.#times.length > 0 && nowMs - this.#times[0]! > this.windowMs) this.#times.shift()
  }
  fps(nowMs: number): number | null {
    while (this.#times.length > 0 && nowMs - this.#times[0]! > this.windowMs) this.#times.shift()
    if (this.#times.length < 2) return null
    const span = this.#times[this.#times.length - 1]! - this.#times[0]!
    return span > 0 ? ((this.#times.length - 1) * 1000) / span : null
  }
  reset(): void {
    this.#times.length = 0
  }
}

/** File name offered for a snapshot: `<project>-<camera>-<yyyymmdd-hhmmss>.png`. */
export function snapshotFileName(projectName: string, cameraName: string, at: Date): string {
  const slug = (s: string) =>
    s
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'camera'
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${at.getFullYear()}${p(at.getMonth() + 1)}${p(at.getDate())}-${p(at.getHours())}${p(at.getMinutes())}${p(at.getSeconds())}`
  return `${slug(projectName)}-${slug(cameraName)}-${stamp}.png`
}

/** Folder of a project file path (either separator), or null. */
export function folderOf(path: string | null): string | null {
  if (!path) return null
  const i = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return i > 0 ? path.slice(0, i) : null
}

/** Default save path of a snapshot: next to the project file when it is saved. */
export function snapshotDefaultPath(projectFilePath: string | null, fileName: string): string {
  const dir = folderOf(projectFilePath)
  if (!dir) return fileName
  const sep = projectFilePath!.includes('\\') ? '\\' : '/'
  return `${dir}${sep}${fileName}`
}
