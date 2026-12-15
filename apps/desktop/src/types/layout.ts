import type { CameraPreset } from '@cirku/project-format'

export type LeftTab = 'parts' | 'scene'
export type BottomTab = 'serial' | 'problems'
export type ViewportTool = 'select' | 'move' | 'rotate'
export type CameraPresetId = CameraPreset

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
  | { kind: 'focus'; target: [number, number, number]; seq: number }
  | { kind: 'home'; seq: number }
