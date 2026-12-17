import { z } from 'zod'
import {
  DASHBOARD_COLUMNS,
  dashboardWidgetSchema,
  type DashboardWidget,
  type ProjectDocument,
} from '@cirku/project-format'
import { CommandError, defineCommand } from '../command'

function widgetsOf(project: ProjectDocument): DashboardWidget[] {
  return project.dashboard?.widgets ?? []
}

/** An empty dashboard is stored as no dashboard, so undo of the first add restores the file exactly. */
function withWidgets(project: ProjectDocument, widgets: DashboardWidget[]): ProjectDocument {
  if (widgets.length === 0) {
    const rest = { ...project }
    delete rest.dashboard
    return rest
  }
  return { ...project, dashboard: { ...project.dashboard, widgets } }
}

function findWidget(project: ProjectDocument, id: string): DashboardWidget {
  const widget = widgetsOf(project).find((w) => w.id === id)
  if (!widget) throw new CommandError(`No dashboard widget with id "${id}".`)
  return widget
}

function checkFits(x: number, w: number) {
  if (x + w > DASHBOARD_COLUMNS) {
    throw new CommandError(
      `Widget does not fit the ${DASHBOARD_COLUMNS}-column grid (x ${x} + w ${w}).`,
    )
  }
}

export const addDashboardWidget = defineCommand({
  name: 'add_dashboard_widget',
  description:
    'Add a widget to the MQTT dashboard: a gauge, line_chart, switch or value_tile placed on the 12-column grid (x/w in columns, y/h in rows) and bound to an MQTT topic. `field` picks a number out of JSON payloads (e.g. "data.raw").',
  group: 'build',
  mutates: true,
  costly: false,
  input: dashboardWidgetSchema.extend({
    title: dashboardWidgetSchema.shape.title.default(''),
    topic: dashboardWidgetSchema.shape.topic.default(''),
    /** Position in the widget list (used by undo of remove). Appends when omitted. */
    index: z.number().int().min(0).optional(),
  }),
  execute(project, { index, ...widget }) {
    const widgets = widgetsOf(project)
    if (widgets.some((w) => w.id === widget.id)) {
      throw new CommandError(`A dashboard widget with id "${widget.id}" already exists.`)
    }
    checkFits(widget.x, widget.w)
    const next = [...widgets]
    next.splice(index ?? next.length, 0, widget)
    return {
      project: withWidgets(project, next),
      output: { widget },
      inverse: { name: 'remove_dashboard_widget', input: { id: widget.id } },
    }
  },
})

const OPTIONAL_STRING_KEYS = ['field', 'unit', 'onPayload', 'offPayload', 'publishTopic'] as const
const OPTIONAL_NUMBER_KEYS = ['min', 'max', 'windowSec'] as const

export const updateDashboardWidget = defineCommand({
  name: 'update_dashboard_widget',
  description:
    'Change a dashboard widget’s settings (title, topic, field, unit, min, max, windowSec, onPayload, offPayload, publishTopic). Pass null or an empty string to clear an optional setting.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: z.string().min(1),
    title: dashboardWidgetSchema.shape.title.optional(),
    topic: dashboardWidgetSchema.shape.topic.optional(),
    field: z.string().max(128).nullable().optional(),
    unit: z.string().max(16).nullable().optional(),
    min: z.number().nullable().optional(),
    max: z.number().nullable().optional(),
    windowSec: z.number().positive().max(86400).nullable().optional(),
    onPayload: z.string().max(256).nullable().optional(),
    offPayload: z.string().max(256).nullable().optional(),
    publishTopic: z.string().max(256).nullable().optional(),
  }),
  execute(project, patch) {
    const existing = findWidget(project, patch.id)
    const next: DashboardWidget = { ...existing }
    const inverse: Record<string, unknown> = { id: existing.id }

    if (patch.title !== undefined) {
      inverse.title = existing.title
      next.title = patch.title
    }
    if (patch.topic !== undefined) {
      inverse.topic = existing.topic
      next.topic = patch.topic.trim()
    }
    for (const key of OPTIONAL_STRING_KEYS) {
      const value = patch[key]
      if (value === undefined) continue
      inverse[key] = existing[key] ?? null
      // Payloads may legitimately be whitespace; other strings are trimmed.
      const cleaned = key === 'onPayload' || key === 'offPayload' ? value : value?.trim()
      if (cleaned === null || cleaned === undefined || cleaned === '') delete next[key]
      else next[key] = cleaned
    }
    for (const key of OPTIONAL_NUMBER_KEYS) {
      const value = patch[key]
      if (value === undefined) continue
      inverse[key] = existing[key] ?? null
      if (value === null) delete next[key]
      else next[key] = value
    }

    return {
      project: withWidgets(
        project,
        widgetsOf(project).map((w) => (w.id === existing.id ? next : w)),
      ),
      output: { widget: next },
      inverse: { name: 'update_dashboard_widget', input: inverse },
    }
  },
})

export const moveDashboardWidget = defineCommand({
  name: 'move_dashboard_widget',
  description:
    'Move and/or resize a dashboard widget on the 12-column grid (x/w in columns, y/h in rows).',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({
    id: z.string().min(1),
    x: dashboardWidgetSchema.shape.x.optional(),
    y: dashboardWidgetSchema.shape.y.optional(),
    w: dashboardWidgetSchema.shape.w.optional(),
    h: dashboardWidgetSchema.shape.h.optional(),
  }),
  execute(project, { id, x, y, w, h }) {
    const existing = findWidget(project, id)
    const next: DashboardWidget = {
      ...existing,
      x: x ?? existing.x,
      y: y ?? existing.y,
      w: w ?? existing.w,
      h: h ?? existing.h,
    }
    checkFits(next.x, next.w)
    return {
      project: withWidgets(
        project,
        widgetsOf(project).map((item) => (item.id === id ? next : item)),
      ),
      output: { widget: next },
      inverse: {
        name: 'move_dashboard_widget',
        input: { id, x: existing.x, y: existing.y, w: existing.w, h: existing.h },
      },
    }
  },
})

export const removeDashboardWidget = defineCommand({
  name: 'remove_dashboard_widget',
  description: 'Delete a widget from the MQTT dashboard.',
  group: 'build',
  mutates: true,
  costly: false,
  input: z.object({ id: z.string().min(1) }),
  execute(project, { id }) {
    const widgets = widgetsOf(project)
    const index = widgets.findIndex((w) => w.id === id)
    if (index < 0) throw new CommandError(`No dashboard widget with id "${id}".`)
    return {
      project: withWidgets(
        project,
        widgets.filter((w) => w.id !== id),
      ),
      output: {},
      inverse: { name: 'add_dashboard_widget', input: { ...widgets[index], index } },
    }
  },
})
