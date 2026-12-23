import { resolveMovingObject } from '@cirku/project-format'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

/**
 * Turns the 3D camera to a moving object and its whole path. A new car stands well outside the
 * view of a desk-size circuit, so without this nothing seems to happen when it is added.
 */
export function focusMovingObject(id: string): void {
  const { project } = useProjectStore()
  const record = project.environment.people?.find((p) => p.id === id)
  if (!record) return
  const { sizeM } = resolveMovingObject(record, project.scene.models ?? [])
  // The circuit at the origin stays in view too.
  const xs = [0, ...record.waypoints.map((w) => w[0])]
  const zs = [0, ...record.waypoints.map((w) => w[2])]
  const mid = (v: number[]) => (Math.min(...v) + Math.max(...v)) / 2
  const span = (v: number[]) => Math.max(...v) - Math.min(...v)
  const extent = Math.hypot(span(xs), span(zs)) + sizeM
  useEditorStore().requestCameraFocus([mid(xs), 0, mid(zs)], Math.min(20, extent * 1.6))
}
