import type { BoardCoreId, InstalledCoreInfo } from '@cirku/ui'

export interface BoardCoreRequirement {
  readonly coreId: BoardCoreId
  readonly displayName: string
  readonly approxDownloadMb: number
  readonly fqbn: string
}

const PART_TO_CORE_REQUIREMENT: Readonly<Record<string, BoardCoreRequirement>> = {
  uno: {
    coreId: 'arduino:avr',
    displayName: 'Arduino AVR',
    approxDownloadMb: 145,
    fqbn: 'arduino:avr:uno',
  },
  nano: {
    coreId: 'arduino:avr',
    displayName: 'Arduino AVR',
    approxDownloadMb: 145,
    fqbn: 'arduino:avr:nano',
  },
  pro_mini: {
    coreId: 'arduino:avr',
    displayName: 'Arduino AVR',
    approxDownloadMb: 145,
    fqbn: 'arduino:avr:pro',
  },
  mega2560: {
    coreId: 'arduino:avr',
    displayName: 'Arduino AVR',
    approxDownloadMb: 145,
    fqbn: 'arduino:avr:mega',
  },
  // ESP32 sketches build against the Cirku HAL with Zig, downloaded on first use (ADR-052).
  esp32_devkit_v1: {
    coreId: 'cirku:zig',
    displayName: 'ESP32',
    approxDownloadMb: 100,
    fqbn: 'cirku:esp32hal:devkit',
  },
  esp32_cam: {
    coreId: 'cirku:zig',
    displayName: 'ESP32',
    approxDownloadMb: 100,
    fqbn: 'cirku:esp32hal:devkit',
  },
  // The ESP8266 boards use the same Zig-built HAL (ADR-054).
  esp8266_nodemcu: {
    coreId: 'cirku:zig',
    displayName: 'ESP8266',
    approxDownloadMb: 100,
    fqbn: 'cirku:esp8266hal:nodemcu',
  },
  esp01: {
    coreId: 'cirku:zig',
    displayName: 'ESP8266',
    approxDownloadMb: 100,
    fqbn: 'cirku:esp8266hal:nodemcu',
  },
  pico: {
    coreId: 'rp2040:rp2040',
    displayName: 'RP2040',
    approxDownloadMb: 210,
    fqbn: 'rp2040:rp2040:rpipico',
  },
  pico_w: {
    coreId: 'rp2040:rp2040',
    displayName: 'RP2040',
    approxDownloadMb: 210,
    fqbn: 'rp2040:rp2040:rpipicow',
  },
}

/** Resolve which Arduino board core a catalog part requires, or null for non-programmable parts. */
export function getRequiredCoreForPart(partId: string): BoardCoreRequirement | null {
  return PART_TO_CORE_REQUIREMENT[partId] ?? null
}

/** True for on-demand downloads (ESP32 compiler, RP2040 core) that prompt on first use. */
export function isOnDemandBoardCore(coreId: BoardCoreId): boolean {
  return coreId === 'cirku:zig' || coreId === 'rp2040:rp2040'
}

/**
 * Whether Settings → Compilers lists this entry. The simulator builds ESP32 with Zig; the
 * arduino-cli ESP32 core is only for uploading to a real ESP32 (ADR-085) and is downloaded on
 * the first such upload, so it only shows once installed.
 */
export function isListedInSettings(core: Pick<InstalledCoreInfo, 'id' | 'installed'>): boolean {
  return core.id !== 'esp32:esp32' || core.installed
}

/** Zig is pinned, so it offers no Update (only Remove). */
export function canUpdate(coreId: BoardCoreId): boolean {
  return coreId !== 'cirku:zig'
}

const CORE_NOT_INSTALLED = /^CORE_NOT_INSTALLED:([a-z0-9]+:[a-z0-9]+):\s*/

/**
 * The desktop compile command fails with `CORE_NOT_INSTALLED:<core id>: <text>` when a download
 * is missing or was cut off. Returns the core id and the text without the prefix.
 */
export function parseMissingCoreError(message: string): { coreId: string; text: string } | null {
  const match = CORE_NOT_INSTALLED.exec(message)
  if (!match) return null
  return { coreId: match[1]!, text: message.slice(match[0].length) }
}

/** Format the first-use download prompt copy per `Wiring and Running v1.md`. */
export function formatMissingCorePrompt(req: BoardCoreRequirement): string {
  return `The ${req.displayName} compiler isn't installed yet (about ${req.approxDownloadMb} MB). Download now?`
}

/** Format core disk usage cleanly ("148 MB", "0 B", "1.2 GB"). */
export function formatDiskSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(0)} KB`
  const mb = kb / 1024
  if (mb < 1024) return `${mb.toFixed(0)} MB`
  return `${(mb / 1024).toFixed(2)} GB`
}

/** Find a missing on-demand core needed by the given part if not already installed. */
export function findMissingCoreForPart(
  partId: string,
  cores: readonly InstalledCoreInfo[],
): BoardCoreRequirement | null {
  const req = getRequiredCoreForPart(partId)
  if (!req || !isOnDemandBoardCore(req.coreId)) return null
  const installed = cores.find((c) => c.id === req.coreId)?.installed ?? false
  return installed ? null : req
}
