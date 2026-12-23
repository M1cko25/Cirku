import { MAX_BURNING, type FireKind } from '@cirku/project-format'
import type { FireItemState, FireState } from '@cirku/sim-core'

export const FIRE_KIND_LABELS: Readonly<Record<FireKind, string>> = {
  candle: 'Candle',
  fire: 'Small fire',
  smoke: 'Smoke only',
  box: 'Burnable box',
}

/** Right side of a World panel row while running: "burning", "62 % heated", "burnt" or "off". */
export function fireReading(live: FireItemState | undefined, kind: FireKind = 'box'): string {
  if (!live) return ''
  if (live.burnt) return 'burnt'
  if (live.burning) return kind === 'smoke' ? 'smoking' : 'burning'
  if (live.heat >= 0.01) return `${Math.round(live.heat * 100)} % heated`
  return 'off'
}

/** Why "Light" does not work now, or null when it does. */
export function lightProblem(state: FireState | null, id: string): string | null {
  const live = state?.items[id]
  if (!live) return 'It cannot burn.'
  if (live.burnt) return 'It is burnt out. Stop and run again to light it.'
  if (live.burning) return 'It already burns.'
  const burning = Object.values(state!.items).filter((i) => i.burning).length
  return burning >= MAX_BURNING ? `At most ${MAX_BURNING} things burn at once.` : null
}

/** Low, medium or heavy, for the smoke slider. */
export function smokeLabel(smoke: number): string {
  return smoke < 0.34 ? 'low' : smoke < 0.67 ? 'medium' : 'heavy'
}

/** "1,850 ppm" */
export function formatPpm(ppm: number): string {
  return `${Math.round(ppm).toLocaleString('en-US')} ppm`
}
