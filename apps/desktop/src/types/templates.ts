import type { ProjectDocument } from '@cirku/project-format'

export type TemplateId =
  | 'smart-room'
  | 'greenhouse'
  | 'parking-sensor'
  | 'plant-monitor'
  | 'fire-alarm'
  // Phase 9 (9.16)
  | 'sensor-shield-servo'
  | 'lcd-keypad-menu'
  | 'motor-shield-car'
  | 'ethernet-dht-server'
  | 'esp32-base-pump'
  | 'sense-hat-weather'
  | 'esp32-cam-stream'
  | 'pi-camera-motion'
  | 'half-adder'

/** What a template card in the New project dialog shows (Phase 7 UI v1, section F). */
export interface TemplateMeta {
  readonly id: TemplateId
  readonly name: string
  readonly description: string
  /** Boards the template uses, as short labels for the card. */
  readonly boards: readonly string[]
  /** Part ids shown as the card picture (thumbnail of the main board or sensor). */
  readonly pictureParts: readonly string[]
}

export interface TemplateBuildOptions {
  readonly id: string
  readonly now: string
}

export interface ProjectTemplate {
  readonly meta: TemplateMeta
  build(options: TemplateBuildOptions): ProjectDocument
}
