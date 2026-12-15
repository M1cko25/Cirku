import type { CommandDef } from './command'
import { registerDevice, unregisterDevice, writeFile } from './commands/files'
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
import { addWire, removeWire, updateWire } from './commands/wires'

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
  registerDevice,
  unregisterDevice,
] as CommandDef[]

export const registry: ReadonlyMap<string, CommandDef> = new Map(commands.map((c) => [c.name, c]))
