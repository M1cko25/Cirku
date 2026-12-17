import {
  DASHBOARD_COLUMNS,
  type DashboardWidget,
  type DashboardWidgetType,
} from '@cirku/project-format'

/** Grid geometry of the dashboard canvas (Network and Dashboard v1 D). */
export const DASHBOARD_ROW_HEIGHT_PX = 60
export { DASHBOARD_COLUMNS }

/** Drag data type for palette → grid drops. */
export const DASHBOARD_WIDGET_MIME = 'application/x-cirku-dashboard-widget'

export interface DashboardWidgetKind {
  type: DashboardWidgetType
  label: string
  /** Default size in cells. */
  w: number
  h: number
}

export const DASHBOARD_WIDGET_KINDS: readonly DashboardWidgetKind[] = [
  { type: 'gauge', label: 'Gauge', w: 3, h: 3 },
  { type: 'line_chart', label: 'Line chart', w: 6, h: 4 },
  { type: 'switch', label: 'Switch', w: 3, h: 2 },
  { type: 'value_tile', label: 'Value tile', w: 3, h: 2 },
]

export function widgetKind(type: DashboardWidgetType): DashboardWidgetKind {
  return DASHBOARD_WIDGET_KINDS.find((k) => k.type === type)!
}

export function isDashboardWidgetType(value: unknown): value is DashboardWidgetType {
  return DASHBOARD_WIDGET_KINDS.some((k) => k.type === value)
}

/** Next free id like `gauge-2`. */
export function nextWidgetId(type: DashboardWidgetType, existing: readonly DashboardWidget[]) {
  const prefix = type.replace('_', '-')
  const ids = new Set(existing.map((w) => w.id))
  let n = 1
  while (ids.has(`${prefix}-${n}`)) n++
  return `${prefix}-${n}`
}

export interface CellRect {
  x: number
  y: number
  w: number
  h: number
}

function overlaps(a: CellRect, b: CellRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
}

/** Keep a rectangle on the grid: whole cells, inside the 12 columns, y ≥ 0. */
export function clampCellRect(rect: CellRect): CellRect {
  const w = Math.min(DASHBOARD_COLUMNS, Math.max(1, Math.round(rect.w)))
  const h = Math.min(50, Math.max(1, Math.round(rect.h)))
  const x = Math.min(DASHBOARD_COLUMNS - w, Math.max(0, Math.round(rect.x)))
  const y = Math.min(1000, Math.max(0, Math.round(rect.y)))
  return { x, y, w, h }
}

/** First free spot (row by row) for a widget of size w×h; used when clicking a palette item. */
export function findFreeCell(w: number, h: number, existing: readonly CellRect[]): CellRect {
  for (let y = 0; y < 1000; y++) {
    for (let x = 0; x + w <= DASHBOARD_COLUMNS; x++) {
      const rect = { x, y, w, h }
      if (!existing.some((e) => overlaps(rect, e))) return rect
    }
  }
  return { x: 0, y: 0, w, h }
}

/** Payload for `add_dashboard_widget` with defaults for the widget type. */
export function createWidgetInput(
  type: DashboardWidgetType,
  at: { x: number; y: number } | null,
  existing: readonly DashboardWidget[],
): DashboardWidget {
  const kind = widgetKind(type)
  const rect = at
    ? clampCellRect({ x: at.x, y: at.y, w: kind.w, h: kind.h })
    : findFreeCell(kind.w, kind.h, existing)
  const base: DashboardWidget = {
    id: nextWidgetId(type, existing),
    type,
    ...rect,
    title: kind.label,
    topic: '',
  }
  if (type === 'gauge') return { ...base, min: 0, max: 100 }
  if (type === 'line_chart') return { ...base, windowSec: 60 }
  if (type === 'switch') return { ...base, onPayload: 'ON', offPayload: 'OFF' }
  return base
}

/** Read a dotted path (`data.raw`, `values.0`) out of a parsed JSON value. */
function readPath(value: unknown, path: string): unknown {
  let cur = value
  for (const key of path.split('.').filter(Boolean)) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    const n = Number(trimmed)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/**
 * Number in an MQTT payload: a plain number ("23.5"), or with `field` set, the value at that
 * dotted path of a JSON payload ({"data":{"raw":512}} with field "data.raw"). Null when none.
 */
export function parsePayloadNumber(payload: string | null | undefined, field?: string) {
  if (payload === null || payload === undefined) return null
  const path = field?.trim()
  if (!path) {
    const plain = toNumber(payload)
    if (plain !== null) return plain
    // A JSON number or {"value": n} still reads without a field.
    try {
      const parsed: unknown = JSON.parse(payload)
      return toNumber(parsed) ?? toNumber(readPath(parsed, 'value'))
    } catch {
      return null
    }
  }
  try {
    return toNumber(readPath(JSON.parse(payload), path))
  } catch {
    return null
  }
}

/** Text shown by a value tile: the number (trimmed to 2 decimals), else the payload itself. */
export function formatWidgetValue(payload: string | null | undefined, field?: string): string {
  if (payload === null || payload === undefined) return '—'
  const n = parsePayloadNumber(payload, field)
  if (n !== null) return formatNumber(n)
  if (field?.trim()) {
    try {
      const v = readPath(JSON.parse(payload), field.trim())
      if (typeof v === 'string') return v
    } catch {
      /* not JSON */
    }
    return '—'
  }
  return payload.length > 24 ? `${payload.slice(0, 23)}…` : payload
}

export function formatNumber(n: number): string {
  if (Number.isInteger(n)) return String(n)
  return String(Math.round(n * 100) / 100)
}

/** Switch state from the last payload on its state topic; null when unknown. */
export function switchStateFromPayload(
  payload: string | null | undefined,
  onPayload: string,
  offPayload: string,
): boolean | null {
  if (payload === null || payload === undefined) return null
  const p = payload.trim()
  if (p === onPayload.trim()) return true
  if (p === offPayload.trim()) return false
  const lower = p.toLowerCase()
  if (['on', 'true', '1'].includes(lower)) return true
  if (['off', 'false', '0'].includes(lower)) return false
  return null
}

/** 0..1 position of a value in [min, max], clamped. */
export function gaugeRatio(value: number, min: number, max: number): number {
  if (!(max > min)) return 0
  return Math.min(1, Math.max(0, (value - min) / (max - min)))
}

/** Gauge sweep: 240° arc opening downward. Angles in degrees, 0 = up, clockwise. */
export const GAUGE_START_DEG = -120
export const GAUGE_SWEEP_DEG = 240

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180
  return [cx + r * Math.sin(rad), cy - r * Math.cos(rad)]
}

/** SVG path of an arc from `fromDeg` to `toDeg` (clockwise). */
export function arcPath(cx: number, cy: number, r: number, fromDeg: number, toDeg: number) {
  const sweep = toDeg - fromDeg
  if (sweep <= 0.01) return ''
  const [x1, y1] = polar(cx, cy, r, fromDeg)
  const [x2, y2] = polar(cx, cy, r, toDeg)
  const large = sweep > 180 ? 1 : 0
  const f = (v: number) => Math.round(v * 100) / 100
  return `M ${f(x1)} ${f(y1)} A ${r} ${r} 0 ${large} 1 ${f(x2)} ${f(y2)}`
}

export interface ChartPoint {
  t: number
  v: number
}

/** Numeric samples of a topic inside the last `windowSec` seconds ending at `nowSec`. */
export function chartPoints(
  samples: readonly { t: number; value: string }[] | undefined,
  field: string | undefined,
  nowSec: number,
  windowSec: number,
): ChartPoint[] {
  if (!samples) return []
  const from = nowSec - windowSec
  const out: ChartPoint[] = []
  for (const s of samples) {
    if (s.t < from) continue
    const v = parsePayloadNumber(s.value, field)
    if (v !== null) out.push({ t: s.t, v })
  }
  return out
}

/** Y range with a little headroom; a flat line gets ±1. */
export function chartRange(points: readonly ChartPoint[]): { min: number; max: number } {
  if (points.length === 0) return { min: 0, max: 1 }
  let min = Infinity
  let max = -Infinity
  for (const p of points) {
    if (p.v < min) min = p.v
    if (p.v > max) max = p.v
  }
  if (max - min < 1e-9) return { min: min - 1, max: max + 1 }
  const pad = (max - min) * 0.08
  return { min: min - pad, max: max + pad }
}

/** Polyline points for the chart, x across the time window, y scaled to `range`. */
export function chartPolyline(
  points: readonly ChartPoint[],
  nowSec: number,
  windowSec: number,
  width: number,
  height: number,
  range: { min: number; max: number },
): string {
  const from = nowSec - windowSec
  const span = range.max - range.min || 1
  return points
    .map((p) => {
      const x = ((p.t - from) / windowSec) * width
      const y = height - ((p.v - range.min) / span) * height
      return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`
    })
    .join(' ')
}
