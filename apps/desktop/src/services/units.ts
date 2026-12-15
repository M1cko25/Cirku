const CM_PER_METRE = 100

export function metresToCm(metres: number): number {
  return metres * CM_PER_METRE
}

export function cmToMetres(cm: number): number {
  return cm / CM_PER_METRE
}

/** Format a metre coordinate in centimetres with two decimals, avoiding "-0.00". */
export function formatCm(metres: number): string {
  const cm = metresToCm(metres)
  const rounded = Math.abs(cm) < 0.005 ? 0 : cm
  return rounded.toFixed(2)
}

/** Parse a user-entered centimetre string into metres, or return null if invalid. */
export function parseCmInput(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return null
  return cmToMetres(parsed)
}
