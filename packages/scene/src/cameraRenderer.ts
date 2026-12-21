import {
  CAMERA_RENDER_SETTINGS,
  cameraRenderPlan,
  type CameraGraphicsLevel,
  type PartCameraSpec,
} from '@cirku/parts/camera'
import {
  Color,
  NoToneMapping,
  PerspectiveCamera,
  SRGBColorSpace,
  Vector3,
  WebGLRenderTarget,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from 'three'
import { lensWorldPose, verticalFovDeg, type LensPose } from './cameraPose'

export interface RenderedCameraFrame {
  width: number
  height: number
  /** RGBA, row-major, top row first. */
  data: Uint8Array
}

/**
 * Offscreen render of the 3D scene from a camera part's lens (9.1/9.2). Uses a `WebGLRenderTarget`
 * of the module's size and the fixed `CAMERA_RENDER_SETTINGS` (no AA, shadows or tone mapping) so
 * a frame is a function of the scene only. The viewer's own renderer state is saved and restored.
 */
export class CameraSceneRenderer {
  readonly #renderer: WebGLRenderer
  readonly #camera = new PerspectiveCamera(60, 1, 0.005, 100)
  #target: WebGLRenderTarget | null = null
  #buffer = new Uint8Array(0)
  /** Objects hidden while the camera renders (grid, gizmos, wire helpers). */
  hide: () => Object3D[] = () => []

  constructor(renderer: WebGLRenderer) {
    this.#renderer = renderer
  }

  render(
    scene: Scene,
    pose: LensPose,
    horizontalFovDeg: number,
    width: number,
    height: number,
  ): RenderedCameraFrame {
    const r = this.#renderer
    if (!this.#target || this.#target.width !== width || this.#target.height !== height) {
      this.#target?.dispose()
      this.#target = new WebGLRenderTarget(width, height, { depthBuffer: true, samples: 0 })
      this.#target.texture.colorSpace = SRGBColorSpace
      this.#buffer = new Uint8Array(width * height * 4)
    }
    const cam = this.#camera
    cam.fov = verticalFovDeg(horizontalFovDeg, width, height)
    cam.aspect = width / height
    cam.position.set(...pose.position)
    cam.up.set(...pose.up)
    cam.lookAt(new Vector3(...pose.position).add(new Vector3(...pose.forward)))
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld(true)

    const hidden = this.hide().filter((o) => o.visible)
    for (const o of hidden) o.visible = false
    const prevTarget = r.getRenderTarget()
    const prevShadow = r.shadowMap.enabled
    const prevTone = r.toneMapping
    const prevColor = new Color()
    r.getClearColor(prevColor)
    const prevAlpha = r.getClearAlpha()
    const prevBg = scene.background
    try {
      r.shadowMap.enabled = CAMERA_RENDER_SETTINGS.shadows
      r.toneMapping = NoToneMapping
      r.setClearColor(CAMERA_RENDER_SETTINGS.clearColor, 1)
      r.setRenderTarget(this.#target)
      r.clear()
      r.render(scene, cam)
      r.readRenderTargetPixels(this.#target, 0, 0, width, height, this.#buffer)
    } finally {
      r.setRenderTarget(prevTarget)
      r.shadowMap.enabled = prevShadow
      r.toneMapping = prevTone
      r.setClearColor(prevColor, prevAlpha)
      scene.background = prevBg
      for (const o of hidden) o.visible = true
    }
    // WebGL reads bottom row first: flip to top-down.
    const out = new Uint8Array(width * height * 4)
    const stride = width * 4
    for (let y = 0; y < height; y++) {
      out.set(this.#buffer.subarray((height - 1 - y) * stride, (height - y) * stride), y * stride)
    }
    return { width, height, data: out }
  }

  dispose(): void {
    this.#target?.dispose()
    this.#target = null
  }
}

export interface CameraPumpEntry {
  cameraId: string
  spec: PartCameraSpec
  placement: {
    position: readonly [number, number, number]
    rotation: readonly [number, number, number, number]
    scale: number
  }
  /** Horizontal field of view, degrees. */
  fovDeg: number
  /** The firmware-facing mode (what the sensor outputs). */
  mode: { width: number; height: number; fps: number }
}

export interface CameraFrameRenderer {
  render(
    scene: Scene,
    pose: LensPose,
    fovDeg: number,
    width: number,
    height: number,
  ): RenderedCameraFrame
}

/**
 * Renders each camera at the rate and size its graphics level allows (`cameraRenderPlan`) and
 * hands the frame to `push` (the app forwards it to the sim worker's mailbox). Call `tick` from
 * the render loop with a monotonic millisecond clock.
 */
export class CameraFramePump {
  readonly #renderer: CameraFrameRenderer
  readonly #push: (cameraId: string, frame: RenderedCameraFrame) => void
  readonly #last = new Map<string, number>()
  level: CameraGraphicsLevel = 'high'

  constructor(
    renderer: CameraFrameRenderer,
    push: (cameraId: string, frame: RenderedCameraFrame) => void,
  ) {
    this.#renderer = renderer
    this.#push = push
  }

  /** Renders the cameras that are due; returns how many frames were produced. */
  tick(scene: Scene, entries: readonly CameraPumpEntry[], nowMs: number): number {
    let n = 0
    for (const e of entries) {
      const plan = cameraRenderPlan(this.level, e.mode)
      const last = this.#last.get(e.cameraId)
      if (last !== undefined && nowMs - last < 1000 / plan.fps) continue
      this.#last.set(e.cameraId, nowMs)
      const pose = lensWorldPose(e.spec, {
        position: e.placement.position,
        rotation: e.placement.rotation,
        scale: e.placement.scale,
      })
      this.#push(e.cameraId, this.#renderer.render(scene, pose, e.fovDeg, plan.width, plan.height))
      n++
    }
    return n
  }

  reset(): void {
    this.#last.clear()
  }
}
