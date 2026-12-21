/**
 * Virtual SD card (9.3, ADR-095): files and folders in memory, shared by every board that has a
 * card slot in one project run (ESP32-CAM `SD_MMC`, later the Ethernet shield's slot). It is
 * created by the session when a run starts, so a run begins with an empty card and photos saved
 * by the firmware can be read back (by the same firmware, a test or a later "download card" UI).
 */
export interface SdEntry {
  readonly name: string
  readonly isDirectory: boolean
  readonly size: number
}

/** The card reports 4 GiB but keeps at most this many bytes of files in memory. */
export const SD_REPORTED_BYTES = 4 * 1024 * 1024 * 1024
export const SD_MAX_STORED_BYTES = 64 * 1024 * 1024

export function normalizeSdPath(path: string): string | null {
  const parts: string[] = []
  for (const part of path.replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') return null
    parts.push(part)
  }
  return '/' + parts.join('/')
}

export class VirtualSdCard {
  readonly #files = new Map<string, Uint8Array>()
  readonly #dirs = new Set<string>(['/'])
  #mounted = false
  #used = 0

  get mounted(): boolean {
    return this.#mounted
  }

  /** `SD_MMC.begin()` / `SD.begin()`. */
  begin(): boolean {
    this.#mounted = true
    return true
  }

  end(): void {
    this.#mounted = false
  }

  get totalBytes(): number {
    return SD_REPORTED_BYTES
  }

  get usedBytes(): number {
    return this.#used
  }

  exists(path: string): boolean {
    const p = normalizeSdPath(path)
    return p !== null && this.#mounted && (this.#files.has(p) || this.#dirs.has(p))
  }

  isDirectory(path: string): boolean {
    const p = normalizeSdPath(path)
    return p !== null && this.#dirs.has(p)
  }

  size(path: string): number {
    const p = normalizeSdPath(path)
    return p === null ? 0 : (this.#files.get(p)?.length ?? 0)
  }

  /** The bytes of a file (a copy), or `undefined`. */
  read(path: string): Uint8Array | undefined {
    const p = normalizeSdPath(path)
    const f = p === null || !this.#mounted ? undefined : this.#files.get(p)
    return f ? f.slice() : undefined
  }

  /** Creates (or truncates) a file, or appends. False when the card is full, not mounted, or the folder is missing. */
  write(path: string, data: Uint8Array, append = false): boolean {
    const p = normalizeSdPath(path)
    if (p === null || !this.#mounted || p === '/' || this.#dirs.has(p)) return false
    if (!this.#dirs.has(parentOf(p))) return false
    const old = this.#files.get(p)
    const keep = append && old ? old : new Uint8Array(0)
    const next = new Uint8Array(keep.length + data.length)
    next.set(keep, 0)
    next.set(data, keep.length)
    const delta = next.length - (old?.length ?? 0)
    if (this.#used + delta > SD_MAX_STORED_BYTES) return false
    this.#files.set(p, next)
    this.#used += delta
    return true
  }

  /** Creates a file if it does not exist (so `open(path, FILE_WRITE)` shows up in `exists`). */
  touch(path: string): boolean {
    const p = normalizeSdPath(path)
    if (p === null) return false
    return this.#files.has(p) ? true : this.write(p, new Uint8Array(0))
  }

  remove(path: string): boolean {
    const p = normalizeSdPath(path)
    if (p === null || !this.#mounted) return false
    const f = this.#files.get(p)
    if (!f) return false
    this.#files.delete(p)
    this.#used -= f.length
    return true
  }

  mkdir(path: string): boolean {
    const p = normalizeSdPath(path)
    if (p === null || !this.#mounted) return false
    if (this.#dirs.has(p)) return true
    if (this.#files.has(p) || !this.#dirs.has(parentOf(p))) return false
    this.#dirs.add(p)
    return true
  }

  rmdir(path: string): boolean {
    const p = normalizeSdPath(path)
    if (p === null || p === '/' || !this.#dirs.has(p) || this.list(p).length > 0) return false
    this.#dirs.delete(p)
    return true
  }

  /** Entries directly inside a folder, sorted by name. */
  list(path: string): SdEntry[] {
    const p = normalizeSdPath(path)
    if (p === null || !this.#dirs.has(p)) return []
    const prefix = p === '/' ? '/' : p + '/'
    const out: SdEntry[] = []
    for (const [name, data] of this.#files) {
      if (name.startsWith(prefix) && !name.slice(prefix.length).includes('/')) {
        out.push({ name: name.slice(prefix.length), isDirectory: false, size: data.length })
      }
    }
    for (const dir of this.#dirs) {
      if (dir !== p && dir.startsWith(prefix) && !dir.slice(prefix.length).includes('/')) {
        out.push({ name: dir.slice(prefix.length), isDirectory: true, size: 0 })
      }
    }
    return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  }

  /** Every file path with its bytes (for saving the card next to the project). */
  files(): ReadonlyMap<string, Uint8Array> {
    return new Map([...this.#files].sort((a, b) => (a[0] < b[0] ? -1 : 1)))
  }

  /** Empties the card (a new run). */
  reset(): void {
    this.#files.clear()
    this.#dirs.clear()
    this.#dirs.add('/')
    this.#used = 0
    this.#mounted = false
  }
}

function parentOf(path: string): string {
  const i = path.lastIndexOf('/')
  return i <= 0 ? '/' : path.slice(0, i)
}
