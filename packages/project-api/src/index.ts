export {
  CommandError,
  defineCommand,
  type CommandDef,
  type CommandGroup,
  type ExecuteResult,
  type Invocation,
} from './command'
export { commands, registry } from './registry'
export { createProjectApi, type LoadProjectOptions, type ProjectApi, type RunResult } from './api'
export {
  findOccupancyViolations,
  getOccupiedPinKeys,
  getPinOccupancyMap,
  isPinOccupied,
  makePinRefKey,
  WIRE_OCCUPIED_TOOLTIP,
  type OccupancyViolation,
  type PinOccupant,
} from './occupancy'
