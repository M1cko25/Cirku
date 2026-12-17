/**
 * UF2 (USB Flashing Format) reader for RP2040 images (step 5.1). A UF2 file is a sequence of
 * 512-byte blocks, each carrying up to 476 bytes for a target address. Only blocks for the RP2040
 * family (or without a family) are used; data must land in the 2 MB XIP flash window.
 */

export const UF2_MAGIC_START0 = 0x0a324655
export const UF2_MAGIC_START1 = 0x9e5d5157
export const UF2_MAGIC_END = 0x0ab16f30
export const UF2_FLAG_NOT_MAIN_FLASH = 0x00000001
export const UF2_FLAG_FAMILY_ID_PRESENT = 0x00002000
export const RP2040_FAMILY_ID = 0xe48bff56
export const RP2040_FLASH_START = 0x10000000
export const RP2040_FLASH_SIZE = 2 * 1024 * 1024

export class Uf2Error extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'Uf2Error'
  }
}

export interface Uf2Image {
  /** Lowest and highest flash offsets written (relative to 0x10000000). */
  readonly startOffset: number
  readonly endOffset: number
  /** Number of payload bytes written. */
  readonly bytes: number
}

/** Writes a UF2 image into `flash` (the RP2040's 2 MB flash array). */
export function loadUf2Into(uf2: Uint8Array, flash: Uint8Array): Uf2Image {
  if (uf2.byteLength === 0 || uf2.byteLength % 512 !== 0) {
    throw new Uf2Error('This is not a UF2 file (size is not a multiple of 512 bytes).')
  }
  const view = new DataView(uf2.buffer, uf2.byteOffset, uf2.byteLength)
  let start = Infinity
  let end = 0
  let bytes = 0
  for (let off = 0; off < uf2.byteLength; off += 512) {
    if (
      view.getUint32(off, true) !== UF2_MAGIC_START0 ||
      view.getUint32(off + 4, true) !== UF2_MAGIC_START1 ||
      view.getUint32(off + 508, true) !== UF2_MAGIC_END
    ) {
      throw new Uf2Error(`Bad UF2 block at byte ${off}.`)
    }
    const flags = view.getUint32(off + 8, true)
    const target = view.getUint32(off + 12, true)
    const size = view.getUint32(off + 16, true)
    const familyOrFileSize = view.getUint32(off + 28, true)
    if (flags & UF2_FLAG_NOT_MAIN_FLASH) continue
    if (flags & UF2_FLAG_FAMILY_ID_PRESENT && familyOrFileSize !== RP2040_FAMILY_ID) continue
    if (size > 476) throw new Uf2Error(`UF2 block at byte ${off} has ${size} bytes (max 476).`)
    const flashOffset = target - RP2040_FLASH_START
    if (flashOffset < 0 || flashOffset + size > Math.min(flash.byteLength, RP2040_FLASH_SIZE)) {
      throw new Uf2Error(
        `UF2 block for 0x${target.toString(16)} is outside the Pico's flash (is this an RP2040 file?).`,
      )
    }
    flash.set(uf2.subarray(off + 32, off + 32 + size), flashOffset)
    start = Math.min(start, flashOffset)
    end = Math.max(end, flashOffset + size)
    bytes += size
  }
  if (bytes === 0) throw new Uf2Error('This UF2 file has no data for the RP2040.')
  return { startOffset: start, endOffset: end, bytes }
}
