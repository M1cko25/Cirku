import { z } from 'zod'
import {
  dashboardWidgetSchema,
  deviceSchema,
  environmentSchema,
  environmentZoneSchema,
  partInstanceSchema,
  sceneModelSchema,
  transformSchema,
  realNetworkSchema,
  sensorCurveEntrySchema,
  walkingPersonSchema,
  wireSchema,
} from '@cirku/project-format'

const none = z.object({})
const id = z.object({ id: z.string() })

/** Output schema of every document command written before output schemas existed (ADR-056). */
export const documentOutputs: Record<string, z.ZodType> = {
  rename_project: z.object({ name: z.string() }),
  add_part: z.object({ part: partInstanceSchema }),
  duplicate_part: z.object({ part: partInstanceSchema }),
  restore_part: z.object({ part: partInstanceSchema }),
  unmount_part: z.object({ transform: transformSchema }),
  restore_mount: z.object({ part: partInstanceSchema }),
  remove_part: z.object({ removedWires: z.number().int() }),
  move_part: z.object({ transform: transformSchema }),
  rename_part: z.object({ name: z.string() }),
  set_part_property: z.object({ key: z.string(), value: z.unknown() }),
  set_pin_label: z.object({ pinId: z.string(), label: z.string() }),
  add_wire: z.object({ wire: wireSchema }),
  update_wire: z.object({ wire: wireSchema }),
  remove_wire: none,
  write_file: z.object({ path: z.string() }),
  rename_file: z.object({ path: z.string() }),
  register_device: z.object({ device: deviceSchema }),
  unregister_device: none,
  update_environment: z.object({ environment: environmentSchema }),
  add_zone: id,
  update_zone: z.object({ zone: environmentZoneSchema }),
  remove_zone: id,
  add_person: id,
  update_person: z.object({ person: walkingPersonSchema }),
  remove_person: id,
  add_moving_object: id,
  update_moving_object: z.object({ movingObject: walkingPersonSchema }),
  remove_moving_object: id,
  add_model: id,
  update_model: z.object({ model: sceneModelSchema }),
  remove_model: id,
  add_dashboard_widget: z.object({ widget: dashboardWidgetSchema }),
  update_dashboard_widget: z.object({ widget: dashboardWidgetSchema }),
  move_dashboard_widget: z.object({ widget: dashboardWidgetSchema }),
  remove_dashboard_widget: none,
  set_real_network: z.object({ realNetwork: realNetworkSchema.nullable() }),
  set_sensor_curve: z.object({ entry: sensorCurveEntrySchema.nullable() }),
}

/** The command table's names (Architecture.md) mapped to the command that does the job. */
export const commandAliases: Readonly<Record<string, string>> = {
  place_in_scene: 'move_part',
  set_property: 'set_part_property',
  remove: 'remove_part',
  write_firmware: 'write_file',
  set_environment: 'update_environment',
  add_agent: 'add_moving_object',
}
