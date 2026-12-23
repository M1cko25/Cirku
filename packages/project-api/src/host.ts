/**
 * What the app gives the package so run/observe/code/test commands work. The desktop adapter
 * (apps/desktop/src/services/projectHost.ts) implements it on the Pinia stores; tests use a stub.
 * Plain JSON in and out: no Vue, no DOM, no bigint.
 */

import type { PartManifest } from '@cirku/parts'
import type { PartControl, PartControlValue } from '@cirku/parts/sdk'
import type { CustomPartDraftData, ScriptTestResult } from './customParts'

export interface CameraSourceSummary {
  partId: string
  name: string
  /** `scene`, `webcam` or `file`. */
  source: string
  /** False for a webcam or video / image file. */
  deterministic: boolean
}

export interface PartSummary {
  id: string
  name: string
  category: string
  fidelity: string
}

export interface PartDatasheet extends PartSummary {
  /** One-line description, when the part has one. */
  description?: string
  /** Datasheet-style reference (pinout, truth table, notes) of parts that carry one, e.g. logic ICs. */
  info?: {
    function: string
    package?: string
    pinout?: { pin: number; id: string; label: string }[]
    truthTable?: { headers: string[]; rows: (string | number)[][] }
    notes?: string[]
  }
  properties: Record<string, unknown>
  /** Hands-on controls of a user-built part; work them with `trigger_event` kind `set_control`. */
  controls?: {
    id: string
    kind: string
    label: string
    min?: number
    max?: number
    step?: number
    objects?: string[]
  }[]
  pins: { id: string; label: string; type: string; voltage?: number; direction?: string }[]
}

export interface CompileDiagnosticInfo {
  severity: 'error' | 'warning'
  file?: string
  line?: number
  message: string
}

export interface CompileReport {
  boardId: string
  ok: boolean
  /** Compile time, bytes of firmware, and the raw tool output tail. */
  sizeBytes: number | null
  diagnostics: CompileDiagnosticInfo[]
  summary: string
}

export type SimStatus = 'idle' | 'compiling' | 'running' | 'paused'

export interface SimStatusInfo {
  status: SimStatus
  speed: number
  simTimeSeconds: number
  error: string | null
}

export interface SerialLineInfo {
  id: number
  timeSeconds: number
  text: string
}

/** A real board's serial output (ADR-085). Only readable while the user has the port open. */
export interface RealSerialInfo {
  open: boolean
  port: string | null
  baud: number | null
  lines: SerialLineInfo[]
}

export type PinTone = 'high' | 'low' | 'pwm' | 'analog' | 'conflict' | 'floating'

export interface PinReadingInfo {
  label: string
  tone: PinTone
}

export interface MqttMessageInfo {
  topic: string
  payload: string
  timeSeconds: number
}

export interface SensorValueInfo {
  partId: string
  name: string
  values: Record<string, number>
}

export interface CircuitProblem {
  severity: 'error' | 'warning'
  message: string
  partIds: string[]
}

/** What a user can do to a tank, pot or tap while running (Water Simulation v1). */
export type WaterEventAction =
  | { kind: 'add'; litres: number }
  | { kind: 'empty' }
  | { kind: 'dirt'; ntu: number }
  | { kind: 'salt'; ppt: number }
  | { kind: 'leak'; leak: 'off' | 'drip' | 'hole' }
  | { kind: 'tap'; open: boolean }

/** What a user can do to a fire or a burnable thing while running (Fire and Smoke v1). */
export type FireEventAction = 'light' | 'put_out' | 'more_smoke'

export type WorldEventInput =
  | { kind: 'press_button'; partId: string; pressed: boolean }
  | { kind: 'set_potentiometer'; partId: string; ratio: number; screw?: string }
  | {
      kind: 'set_control'
      partId: string
      control: string
      value: PartControlValue
      holdMs?: number
    }
  | { kind: 'router_power'; routerId: string; enabled: boolean }
  | { kind: 'water'; itemId: string; action: WaterEventAction }
  | { kind: 'fire'; itemId: string; action: FireEventAction }
  | { kind: 'cut_wifi_link'; boardId: string; cut: boolean }
  | { kind: 'send_serial'; boardId: string; text: string }

/** Answer to "upload this custom part" (step 6.8): the app never uploads without the user's click. */
export type CustomPartUploadRequest =
  | { status: 'not_signed_in' }
  | { status: 'no_such_part' }
  | { status: 'waiting_for_user'; message: string }

export interface ProjectHost {
  /** Library parts plus the user's custom parts (for "based on" and id checks). */
  partLibrary(): ReadonlyMap<string, PartManifest>
  /** Custom part drafts live for the session; nothing is saved until save_custom_part_local. */
  getCustomPartDraft(partId: string): CustomPartDraftData | null
  putCustomPartDraft(draft: CustomPartDraftData): void
  /**
   * Test-run a behaviour script in the sandbox (the Part Builder's Test): never throws. Only the
   * desktop app can; headless hosts answer `ok: false`.
   */
  testBehaviourScript(
    script: string,
    pinIds: readonly string[],
    controls?: readonly PartControl[],
  ): Promise<ScriptTestResult>
  /** Save a valid draft to My parts, the same way the Part Builder does. */
  saveCustomPartLocal(
    draft: CustomPartDraftData,
  ): Promise<{ partId: string; name: string; replaced: boolean }>
  /** Open My parts for the user to click Upload. Never uploads by itself. */
  requestCustomPartUpload(
    partId: string,
    visibility: 'private' | 'unlisted' | 'public',
  ): Promise<CustomPartUploadRequest>

  listParts(query?: { category?: string; search?: string }): PartSummary[]
  getPartDatasheet(partId: string): PartDatasheet | null

  /** Compile the board's sketch. Not mocked in the app: the real arduino-cli / Zig runs. */
  compile(boardId: string): Promise<CompileReport>
  lastCompileReport(boardId: string): CompileReport | null

  start(): Promise<SimStatusInfo>
  pause(): SimStatusInfo
  step(): Promise<SimStatusInfo>
  stop(): SimStatusInfo
  setSpeed(speed: number): SimStatusInfo
  status(): SimStatusInfo

  readSerial(boardId: string, options: { afterId?: number; limit: number }): SerialLineInfo[]
  readTerminal(partId: string, options: { limit: number }): string[]
  readRealSerial(options: { afterId?: number; limit: number }): RealSerialInfo
  readPins(partId?: string): Record<string, Record<string, PinReadingInfo>>
  mqttMessages(options: { topic?: string; limit: number }): MqttMessageInfo[]
  sensorValues(): SensorValueInfo[]
  /** Tanks, pots and hoses of the running simulation; nothing when there is no water. */
  waterValues?():
    { items: Record<string, Record<string, number>>; hoses: Record<string, number> } | undefined
  /** Fires, smoke and burnable things of the running simulation; nothing when there are none. */
  fireValues?():
    { items: Record<string, Record<string, number>>; smoke: Record<string, number> } | undefined
  /**
   * Camera parts and where their pictures come from (9.2, 9.6). A webcam or a video / image file
   * is live, so a run that uses one is not repeatable and its test report says so. Hosts without
   * cameras may leave it out.
   */
  cameraSources?(): CameraSourceSummary[]
  screenshot(): Promise<{ mimeType: string; base64: string }>

  triggerEvent(event: WorldEventInput): Promise<void>
  /** Electrical rule checks on the current document. */
  checkCircuit(): CircuitProblem[]
}
