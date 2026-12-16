import { Color } from 'three'
import type { ComputedSceneLighting } from './worldVisuals'

/**
 * Graphics quality levels (World and Custom Parts v1, section F; step 3.10).
 * Rendering only: none of these settings reach the simulation.
 */
export type GraphicsLevel = 'low' | 'medium' | 'high'

export interface GraphicsProfile {
  readonly level: GraphicsLevel
  /** Sun shadows on/off. */
  readonly shadows: boolean
  /** Soft (PCF soft) shadow filtering. */
  readonly softShadows: boolean
  readonly shadowMapSize: number
  /** Upper bound for the renderer pixel ratio (1 = no high-DPI supersampling). */
  readonly maxPixelRatio: number
  /** Render frame cap; `null` = uncapped (display refresh). */
  readonly fpsCap: number | null
  /** No day/night light colour, only brightness. */
  readonly simpleLighting: boolean
  /** Hide the 1 cm minor grid lines (keep 10 cm lines and axes). */
  readonly reducedGrid: boolean
  /** Hide small detail meshes (pins, SMD parts) on parts far from the camera. */
  readonly farDetailCulling: boolean
}

export const GRAPHICS_PROFILES: Readonly<Record<GraphicsLevel, GraphicsProfile>> = {
  low: {
    level: 'low',
    shadows: false,
    softShadows: false,
    shadowMapSize: 512,
    maxPixelRatio: 1,
    fpsCap: 30,
    simpleLighting: true,
    reducedGrid: true,
    farDetailCulling: true,
  },
  medium: {
    level: 'medium',
    shadows: true,
    softShadows: true,
    shadowMapSize: 1024,
    maxPixelRatio: 2,
    fpsCap: 60,
    simpleLighting: false,
    reducedGrid: false,
    farDetailCulling: false,
  },
  high: {
    level: 'high',
    shadows: true,
    softShadows: true,
    shadowMapSize: 2048,
    maxPixelRatio: 2,
    fpsCap: null,
    simpleLighting: false,
    reducedGrid: false,
    farDetailCulling: false,
  },
}

/** Parts farther than this from the camera lose small detail meshes on Low. */
export const FAR_DETAIL_DISTANCE_M = 1.2
/** Meshes with a bounding-sphere radius below this count as "small detail". */
export const SMALL_DETAIL_RADIUS_M = 0.0025

/** Renderer pixel ratio for a profile on a screen with `devicePixelRatio`. */
/**
 * The frame limiter (TresCanvas `fps-limit`, vueuse `useRafFn`) skips whole screen frames, so a
 * plain limit of 60 on a 144 Hz screen renders every 3rd frame = 48 fps, and 30 gives 29 fps.
 * Passing the cap × 1.4 keeps the rate at or above the cap on 60, 120 and 144 Hz screens
 * (60 → 60 / 60 / 72 fps, 30 → 30 / 40 / 36 fps) while still saving most of the GPU time.
 */
export const FPS_LIMIT_HEADROOM = 1.4

export function resolveFrameLimit(profile: GraphicsProfile): number | undefined {
  return profile.fpsCap === null ? undefined : profile.fpsCap * FPS_LIMIT_HEADROOM
}

export function resolvePixelRatio(profile: GraphicsProfile, devicePixelRatio: number): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1
  return Math.min(dpr, profile.maxPixelRatio)
}

function toGrey(hex: string): string {
  const c = new Color(hex)
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b
  return `#${new Color(l, l, l).getHexString()}`
}

/** Low graphics: keep day/night brightness but drop the light colours (white sun, grey sky). */
export function simplifyLighting(lighting: ComputedSceneLighting): ComputedSceneLighting {
  return {
    ...lighting,
    backgroundColor: toGrey(lighting.backgroundColor),
    hemiSkyColor: '#ffffff',
    hemiGroundColor: '#d9dde6',
    sunColor: '#ffffff',
  }
}
