import type { CommandDef } from './command'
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
import { addWire, removeWire } from './commands/wires'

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
  removeWire,
] as CommandDef[]

export const registry: ReadonlyMap<string, CommandDef> = new Map(commands.map((c) => [c.name, c]))
