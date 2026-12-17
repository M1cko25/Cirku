import type { CommandDef } from './command'
import { registerDevice, renameFile, unregisterDevice, writeFile } from './commands/files'
import { renameProject } from './commands/project'
import {
  addPart,
  duplicatePart,
  movePart,
  removePart,
  renamePart,
  restorePart,
  setPartProperty,
  setPinLabel,
} from './commands/parts'
import {
  addDashboardWidget,
  moveDashboardWidget,
  removeDashboardWidget,
  updateDashboardWidget,
} from './commands/dashboard'
import { addModel, removeModel, updateModel } from './commands/models'
import { addWire, removeWire, updateWire } from './commands/wires'
import {
  addPerson,
  addZone,
  removePerson,
  removeZone,
  updateEnvironment,
  updatePerson,
  updateZone,
} from './commands/world'

/** Every command the UI, assistant and MCP server can call. */
export const commands: readonly CommandDef[] = [
  renameProject,
  addPart,
  duplicatePart,
  removePart,
  restorePart,
  movePart,
  renamePart,
  setPartProperty,
  setPinLabel,
  addWire,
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
  addModel,
  updateModel,
  removeModel,
  addDashboardWidget,
  updateDashboardWidget,
  moveDashboardWidget,
  removeDashboardWidget,
] as CommandDef[]

export const registry: ReadonlyMap<string, CommandDef> = new Map(commands.map((c) => [c.name, c]))
