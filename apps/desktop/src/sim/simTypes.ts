import type { SupportedMcu } from '@cirku/emulators'
import type { BreadboardPinContact } from '@cirku/parts/breadboard'
import type { CustomPartPackage } from '@cirku/parts/custom'
import type { PartVisualState } from '@cirku/parts/sdk'
import type { PartManifest } from '@cirku/parts/types'
import type { PartInstance, Wire } from '@cirku/project-format'
import type { BenchSupplyEvaluation, BenchSupplySettings } from '@cirku/sim-core'
import type { WorldProjectInput } from '@/services/worldService'

/**
 * Plain-data messages between the simulation store (main thread) and the simulation worker
 * (ADR-031). Everything here must survive `structuredClone`: no functions, no Vue proxies.
 */

export interface LivePinReading {
  readonly label: string
  readonly tone: 'high' | 'low' | 'pwm' | 'analog' | 'conflict' | 'floating'
}

export interface SimBoardLedState {
  power: boolean
  l13: number
  tx: boolean
  rx: boolean
}

/** The parts of a project the world simulation reads (environment, people, room colliders). */
export type SimWorldInput = WorldProjectInput

/**
 * `rp2040` runs a .uf2 image on rp2040js; the AVR MCUs run Intel HEX on avr8js (ADR-044);
 * `esp32-hal` runs a sketch compiled to WebAssembly against the Cirku HAL and `pi` runs Python
 * on Pyodide, both as guest boards in their own worker (ADR-045..047).
 */
export type SimBoardMcu = SupportedMcu | 'rp2040' | 'esp32-hal' | 'pi'

export interface SimBoardConfig {
  readonly id: string
  readonly partId: string
  readonly mcu: SimBoardMcu
  /** Intel HEX firmware (AVR boards). */
  readonly hex: string
  /** UF2 firmware (RP2040 boards); `hex` is ignored when set. */
  readonly uf2?: Uint8Array
  /** HAL sketch compiled to WebAssembly (`esp32-hal`). */
  readonly wasm?: Uint8Array
  /** `main.py` (`pi`) and other files of the Pi, by absolute path. */
  readonly python?: string
  readonly files?: Readonly<Record<string, string>>
}

export interface SimSessionConfig {
  readonly seed: number
  readonly parts: readonly PartInstance[]
  readonly wires: readonly Wire[]
  /** Breadboard contacts from part transforms (computed on the main thread). */
  readonly contacts: readonly BreadboardPinContact[]
  /** Manifests of the part types in the project (library + custom). */
  readonly manifests: readonly PartManifest[]
  readonly boards: readonly SimBoardConfig[]
  /** Custom parts whose behaviour is "based on" a library part or a template. */
  readonly customBehaviours: readonly Pick<CustomPartPackage, 'manifest' | 'meta'>[]
  readonly world: SimWorldInput
  readonly pressedButtons: readonly string[]
  readonly potRatios: Readonly<Record<string, number>>
  readonly benchSupplies: Readonly<Record<string, Partial<BenchSupplySettings>>>
}

export interface SimBadgeEvent {
  readonly partInstanceId: string
  readonly pinId: string
  readonly text: string
  readonly tone: 'high' | 'low' | 'info'
}

export interface SimUartChunk {
  readonly boardId: string
  readonly bytes: number[]
  /** Simulation time of each byte (same length as `bytes`). */
  readonly timesNs: bigint[]
}

/**
 * State posted by the worker at render rate and after every input. Sections that did not change
 * since the previous snapshot are left out (`undefined`); `badges` and `uart` only hold what is new.
 */
export interface SimSnapshot {
  /** Increases by one per snapshot; the store applies them in order. */
  readonly seq: number
  readonly simTimeNs: bigint
  /** Simulated ms per wall ms over the last ~300 ms while running; `undefined` = unchanged. */
  readonly realTimeRatio?: number
  readonly leds?: Record<string, number>
  readonly visuals?: Record<string, PartVisualState>
  readonly supplies?: Record<string, BenchSupplyEvaluation>
  readonly boardLeds?: Record<string, SimBoardLedState>
  readonly pinReadings?: Record<string, Record<string, LivePinReading>>
  readonly badges: SimBadgeEvent[]
  readonly uart: SimUartChunk[]
  /** Set when the simulation stopped because of an error (e.g. an emulator fault). */
  readonly error?: string
}
