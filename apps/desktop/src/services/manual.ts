import type { CatalogPartItem } from '@/types/parts'
import type { EditorProblem } from '@/types/layout'
import { SITE_URL } from './siteUrl'

/**
 * Pages of the manual the app links to (Links to the Manual v1, step 10.11). The website copies this
 * list (Cirku-web, scripts/sync-from-app.mjs) and its checks fail when a page or heading is gone, so
 * every page the app opens must be named here, except part pages (`partManualPath`).
 */
export const MANUAL_PAGES = {
  start: '/docs/why-cirku',
  problemErrors: '/docs/problems#errors-that-block-run',
  problemWarnings: '/docs/problems#warnings-that-do-not-block-run',
  compilerErrors: '/docs/problems#compiler-errors',
  downloadFails: '/docs/troubleshooting#compiler-download-fails',
  boardNotListed: '/docs/real-boards#my-board-isnt-listed-drivers-and-permissions',
  noWifi: '/docs/troubleshooting#no-wi-fi-connection',
} as const

export const manualUrl = (path: string) => `${SITE_URL}${path}`

/** The page of a built-in part; parts people made themselves have none. */
export function partManualPath(part: CatalogPartItem | null | undefined): string | null {
  return part && !part.custom ? `/parts/${part.id}` : null
}

/** Circuit problems the Problems page explains, by the second piece of their id (`erc:<kind>:…`). */
const EXPLAINED: ReadonlySet<string> = new Set([
  'short_vcc_gnd',
  'voltage_conflict',
  'driver_conflict',
  'overvoltage',
  'above_rating',
  'ic_output_short',
  'ic_floating_input',
  'ic_no_power',
  'led_no_resistor',
  'led_overcurrent',
])

/** Where the manual explains a row of the Problems list, or null when it does not. */
export function problemManualPath(
  problem: Pick<EditorProblem, 'id' | 'source' | 'severity'>,
): string | null {
  if (problem.source === 'compiler') return MANUAL_PAGES.compilerErrors
  const [area, kind] = problem.id.split(':')
  const explained = area === 'wiring-occupancy' || (area === 'erc' && EXPLAINED.has(kind ?? ''))
  if (!explained) return null
  return problem.severity === 'error' ? MANUAL_PAGES.problemErrors : MANUAL_PAGES.problemWarnings
}
