import type { AnyCommandDef, CommandDef, CommandGroup } from './command'
import { addDevice, connectPins } from './commands/assist'
import { batch, bindBatchLookup } from './commands/batch'
import * as customParts from './commands/customParts'
import * as host from './commands/host'
import { getBuildingGuide } from './commands/guide'
import { getProject, getSceneGraph, getWiring } from './commands/inspect'
import { documentOutputs } from './outputs'
import { addContent, removeContent } from './commands/content'
import { registerDevice, renameFile, unregisterDevice, writeFile } from './commands/files'
import { renameProject } from './commands/project'
import {
  addPart,
  duplicatePart,
  movePart,
  mountPart,
  removePart,
  renamePart,
  restoreMount,
  restorePart,
  setPartProperty,
  setPinLabel,
  unmountPart,
} from './commands/parts'
import {
  addDashboardWidget,
  moveDashboardWidget,
  removeDashboardWidget,
  updateDashboardWidget,
} from './commands/dashboard'
import { addModel, removeModel, updateModel } from './commands/models'
import { setRealNetwork, setSensorCurve } from './commands/network'
import { addWire, removeWire, updateWire } from './commands/wires'
import {
  addMovingObject,
  addPerson,
  addZone,
  removeMovingObject,
  removePerson,
  removeZone,
  updateEnvironment,
  updateMovingObject,
  updatePerson,
  updateZone,
} from './commands/world'
import {
  addFireItem,
  removeFireItem,
  restoreFire,
  setSmokeRoom,
  updateFireItem,
} from './commands/fire'
import {
  addHose,
  addWaterItem,
  placeInWater,
  removeHose,
  removeWaterItem,
  restoreWater,
  setRain,
  updateWaterItem,
} from './commands/water'

const WORLD_COMMANDS = new Set([
  'set_sensor_curve',
  'update_environment',
  'add_zone',
  'update_zone',
  'remove_zone',
  'add_person',
  'update_person',
  'remove_person',
  'add_moving_object',
  'update_moving_object',
  'remove_moving_object',
  'add_water_item',
  'update_water_item',
  'remove_water_item',
  'add_hose',
  'remove_hose',
  'set_rain',
  'place_in_water',
  'restore_water',
  'add_fire_item',
  'update_fire_item',
  'remove_fire_item',
  'set_smoke_room',
  'restore_fire',
])

const baseDocumentCommands = [
  getProject,
  getSceneGraph,
  getWiring,
  getBuildingGuide,
  renameProject,
  addPart,
  addDevice,
  duplicatePart,
  removePart,
  restorePart,
  movePart,
  mountPart,
  unmountPart,
  restoreMount,
  renamePart,
  setPartProperty,
  setPinLabel,
  addWire,
  connectPins,
  updateWire,
  removeWire,
  writeFile,
  renameFile,
  registerDevice,
  unregisterDevice,
  updateEnvironment,
  addZone,
  updateZone,
  removeZone,
  addPerson,
  updatePerson,
  removePerson,
  addMovingObject,
  updateMovingObject,
  removeMovingObject,
  addWaterItem,
  updateWaterItem,
  removeWaterItem,
  addHose,
  removeHose,
  setRain,
  placeInWater,
  restoreWater,
  addFireItem,
  updateFireItem,
  removeFireItem,
  setSmokeRoom,
  restoreFire,
  addModel,
  updateModel,
  removeModel,
  addDashboardWidget,
  updateDashboardWidget,
  moveDashboardWidget,
  removeDashboardWidget,
  addContent,
  removeContent,
  setRealNetwork,
  setSensorCurve,
  batch,
] as CommandDef[]

/**
 * Commands only the user may run from the app's own screens: never the assistant or an MCP
 * client, and not listed as tools. Turning on the real-internet bridge is one (8.6).
 */
export const USER_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  'set_real_network',
  'add_content',
  'remove_content',
])

/** Commands that change or read the document only. The Project API runs these with undo. */
export const documentCommands: readonly CommandDef[] = baseDocumentCommands.map((def) => {
  const group: CommandGroup = WORLD_COMMANDS.has(def.name) ? 'world' : def.group
  return { ...def, group, output: documentOutputs[def.name] ?? def.output }
})

/** Commands that act on the running app (simulation, compiler, viewport) through a ProjectHost. */
export const hostCommands: readonly AnyCommandDef[] = [
  host.listParts,
  host.getPartDatasheet,
  host.checkCircuit,
  host.compile,
  host.getCompileErrors,
  host.start,
  host.pause,
  host.step,
  host.stop,
  host.setSpeed,
  host.getStatus,
  host.readSerial,
  host.readRealSerial,
  host.readTerminal,
  host.readPins,
  host.getMqttMessages,
  host.getSensorValues,
  host.screenshotView,
  host.triggerEvent,
  host.assertCommand,
  host.runTestSuite,
  host.getTestReport,
  customParts.getPartSpecSchema,
  customParts.createCustomPart,
  customParts.validateCustomPart,
  customParts.previewCustomPart,
  customParts.saveCustomPartLocal,
  customParts.uploadCustomPart,
] as AnyCommandDef[]

/** Every command the UI, assistant and MCP server can call. */
export const commands: readonly AnyCommandDef[] = [...documentCommands, ...hostCommands]

export const registry: ReadonlyMap<string, AnyCommandDef> = new Map(
  commands.map((c) => [c.name, c]),
)
export const documentRegistry: ReadonlyMap<string, CommandDef> = new Map(
  documentCommands.map((c) => [c.name, c]),
)
// A batch can hold only commands the caller could run one by one (no user-only ones).
bindBatchLookup((name) => (USER_ONLY_COMMANDS.has(name) ? undefined : documentRegistry.get(name)))
