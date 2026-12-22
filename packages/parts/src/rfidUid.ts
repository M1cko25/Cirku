/** Parts that act as an RFID card. */
export const RFID_CARD_PART_IDS: ReadonlySet<string> = new Set(['rfid_card', 'rfid_tag'])
export const RFID_READER_PART_ID = 'rfid_rc522'

/** `"DE AD BE EF"`, `"de:ad:be:ef"` or `"DEADBEEF"` to bytes; null unless 4 or 7 whole bytes. */
export function parseRfidUid(text: unknown): number[] | null {
  if (typeof text !== 'string') return null
  const hex = text.replace(/0x/gi, '').replace(/[\s:,-]/g, '')
  if (!/^[0-9a-f]+$/i.test(hex) || (hex.length !== 8 && hex.length !== 14)) return null
  return hex.match(/../g)!.map((b) => parseInt(b, 16))
}

export function formatRfidUid(uid: readonly number[]): string {
  return uid.map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ')
}

/**
 * UID for a card that is added to a project: `wanted` when no other card has it, else a 4-byte UID
 * made from the new part's id (the same id always gives the same UID).
 */
export function freeRfidUid(wanted: unknown, taken: readonly unknown[], partInstanceId: string) {
  const norm = (v: unknown) => {
    const bytes = parseRfidUid(v)
    return bytes ? formatRfidUid(bytes) : null
  }
  const used = new Set(taken.map(norm))
  const first = norm(wanted)
  if (first && !used.has(first)) return first
  for (let salt = 0; ; salt++) {
    let h = 0x811c9dc5
    for (const ch of `${partInstanceId}#${salt}`) {
      h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0
    }
    // 0x08 marks a random UID and 0x88 is the cascade tag: real 4-byte UIDs start with neither.
    const bytes = [h >>> 24, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff]
    const uid = formatRfidUid(bytes)
    if (bytes[0] !== 0x08 && bytes[0] !== 0x88 && !used.has(uid)) return uid
  }
}
