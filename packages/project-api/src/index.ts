export {
  CommandError,
  defineCommand,
  defineHostCommand,
  type AnyCommandDef,
  type Author,
  type CommandDef,
  type CommandGroup,
  type CommandMeta,
  type ExecuteResult,
  type HostCommandDef,
  type Invocation,
} from './command'
export { commands, documentCommands, hostCommands, registry } from './registry'
export { commandAliases } from './outputs'
export {
  createProjectApi,
  type HistoryItem,
  type LoadProjectOptions,
  type ProjectApi,
  type RunResult,
} from './api'
export { diffProjects, isEmptyChange, changeSummarySchema, type ChangeSummary } from './changes'
export type * from './host'
export {
  createCommandRunner,
  type AccessMode,
  type CommandRunner,
  type InvokeResult,
  type RunnerOptions,
} from './runner'
export { listCommandSchemas, type CommandJsonSchema } from './jsonSchema'
export {
  createMcpHandler,
  createRateLimiter,
  displayClientName,
  listMcpTools,
  DEFAULT_RATE_LIMITS,
  MCP_VERSIONS,
  STATUS_TOOL,
  type JsonRpcResponse,
  type McpActivity,
  type McpActivityStatus,
  type McpHandler,
  type McpHandlerOptions,
  type McpTool,
  type RateLimit,
} from './mcp'
export {
  createCustomPartDraft,
  customPartInputSchema,
  draftToPackage,
  listBasedOnChoices,
  previewCustomPartDraft,
  validateCustomPartDraft,
  type CustomPartDraftData,
  type CustomPartInput,
  type DraftValidation,
  type ScriptTestResult,
} from './customParts'
export { createMemoryCustomPartsHost } from './customPartsMemory'
export {
  assertionSchema,
  evaluateAssertion,
  type Assertion,
  type TestReport,
} from './commands/host'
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
export type { ProjectContent } from './commands/content'
