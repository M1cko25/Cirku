import type { CameraPreset, PinRef, Transform } from '@cirku/project-format'
import type { Vec3, ViewportPinPick } from '@cirku/scene'

export type LeftTab = 'parts' | 'scene' | 'world' | 'network' | 'market'
export type BottomTab =
  'code' | 'serial' | 'camera' | 'plotter' | 'network' | 'terminal' | 'problems'
/** Tabs of the Settings dialog (File → Settings…, Ctrl+,). */
export type SettingsSection = 'compilers' | 'ai' | 'graphics' | 'privacy' | 'account' | 'hardware'
export type ViewportTool = 'hand' | 'select' | 'move' | 'rotate' | 'wire'
export type ViewMode = '3d' | 'breadboard' | 'split' | 'dashboard'
export type CameraPresetId = CameraPreset

export interface DraftWireState {
  from: PinRef
  bends3d: Vec3[]
  color: string
}

export type HoveredWirePin = ViewportPinPick

export interface LayoutPreferences {
  leftWidth: number
  leftCollapsed: boolean
  rightWidth: number
  rightCollapsed: boolean
  bottomHeight: number
  bottomCollapsed: boolean
  activeLeftTab: LeftTab
  activeBottomTab: BottomTab
}

export type CameraRequest =
  | { kind: 'preset'; preset: CameraPresetId; seq: number }
  | { kind: 'focus'; target: [number, number, number]; distanceM?: number; seq: number }
  | { kind: 'home'; seq: number }

export interface PlacingLandingPose {
  position: Vec3
  yawRad: number
  /** Full rotation when the place decides it (the sensor holder of a water tank). */
  rotation?: Transform['rotation']
}

export interface PlacingState {
  partId: string
  rotationY: number
  clientX: number
  clientY: number
  freeSnap: boolean
}

export interface QuickPlaceRequest {
  partId: string
  seq: number
}

export interface LiveTransformState {
  partId: string
  transform: Transform
}

export interface HoveredPinTarget {
  partInstanceId: string
  pinId: string
}

export interface EditorProblem {
  id: string
  partInstanceId?: string
  wireId?: string
  source?: 'model' | 'compiler' | 'erc' | 'wiring'
  file?: string
  line?: number
  column?: number
  severity: 'error' | 'warning'
  message: string
}
