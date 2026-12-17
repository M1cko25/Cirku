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
  esp32_devkit_v1: {
    coreId: 'esp32:esp32',
    displayName: 'ESP32',
    approxDownloadMb: 300,
    fqbn: 'esp32:esp32:esp32',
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

/** True for on-demand downloadable cores (ESP32, RP2040) that prompt the user on first use. */
export function isOnDemandBoardCore(coreId: BoardCoreId): boolean {
  return coreId === 'esp32:esp32' || coreId === 'rp2040:rp2040'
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
