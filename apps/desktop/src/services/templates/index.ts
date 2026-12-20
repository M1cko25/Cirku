import type { ProjectTemplate, TemplateId, TemplateMeta } from '@/types/templates'
import { greenhouseTemplate } from './greenhouse'
import { parkingSensorTemplate } from './parkingSensor'
import { plantMonitorTemplate } from './plantMonitor'
import { smartRoomTemplate } from './smartRoom'

export const projectTemplates: readonly ProjectTemplate[] = [
  smartRoomTemplate,
  greenhouseTemplate,
  parkingSensorTemplate,
  plantMonitorTemplate,
]

export const templateMetas: readonly TemplateMeta[] = projectTemplates.map((t) => t.meta)

export function getTemplate(id: TemplateId): ProjectTemplate | undefined {
  return projectTemplates.find((t) => t.meta.id === id)
}
