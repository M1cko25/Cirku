import type { McpActivityStatus } from '@cirku/project-api'

/** Plain words for the AI activity list; any other tool falls back to its name ("Add part"). */
const TOOL_LABELS: Record<string, string> = {
  get_project: 'Read the project',
  get_scene_graph: 'Read the scene',
  get_wiring: 'Read the wiring',
  get_building_guide: 'Read the building guide',
  list_parts: 'Browse the parts',
  get_part_datasheet: 'Read a datasheet',
  get_compile_errors: 'Read the compile errors',
  read_serial: 'Read the serial monitor',
  screenshot_view: 'Look at the 3D view',
  connect_pins: 'Connect wires',
  write_file: 'Write code',
  compile: 'Compile the code',
  start: 'Run the simulation',
  stop: 'Stop the simulation',
  batch: 'Make several changes',
  add_part: 'Add a part',
  add_device: 'Add a board',
  cirku_status: 'Check the connection',
}

export function activityLabel(tool: string): string {
  const words = tool.replace(/_/g, ' ')
  return TOOL_LABELS[tool] ?? words.charAt(0).toUpperCase() + words.slice(1)
}

export const ACTIVITY_STATUS_TEXT: Record<McpActivityStatus, string> = {
  ok: '',
  error: 'failed',
  refused: 'refused (read only)',
  'rate-limited': 'rate limit hit',
}

/** "Claude Desktop", "Claude Desktop and Cursor"; a client that has not said its name is "An AI app". */
export function connectedNames(connections: readonly { client: string | null }[]): string {
  const names = [...new Set(connections.flatMap((c) => (c.client ? [c.client] : [])))]
  if (names.length === 0) return 'An AI app'
  if (names.length === 1) return names[0]!
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
