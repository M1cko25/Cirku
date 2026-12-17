import type { CircuitProblem } from '@cirku/project-api'

export type AssistantMode = 'explain' | 'suggest'

export type ContextChipId = 'selection' | 'wiring' | 'serial' | 'terminal' | 'compile' | 'code'

export interface ContextChip {
  id: ContextChipId
  label: string
}

/** A content block as the Messages API sends and expects it (kept as it came, thinking included). */
export type ApiBlock = { type: string; [key: string]: unknown }

export interface ApiMessage {
  role: 'user' | 'assistant'
  content: string | ApiBlock[]
}

/** A Messages API streaming event (message_start, content_block_delta, ...). */
export interface StreamEvent {
  type: string
  [key: string]: unknown
}

export interface ModelRequest {
  model: string
  max_tokens: number
  system: string
  messages: ApiMessage[]
  tools: ToolDefinition[]
}

export interface ToolDefinition {
  name: string
  description: string
  input_schema: Record<string, unknown>
}

/** The model side of the assistant. The real one streams through Rust; tests use a script. */
export interface AiProvider {
  /** Resolves when the stream ends or is aborted; rejects with a readable message on failure. */
  stream(
    request: ModelRequest,
    onEvent: (event: StreamEvent) => void,
    signal?: AbortSignal,
  ): Promise<void>
}

export type StepKind = 'part' | 'wire' | 'code' | 'setting' | 'other'

/** One changing command the assistant asked for. Nothing runs until the user applies it. */
export interface ProposedStep {
  id: string
  name: string
  input: unknown
  /** Plain words: "Add LED · 5 mm red". */
  label: string
  kind: StepKind
  /** For code changes: lines added and removed, and the before/after text for the diff view. */
  code?: { path: string; added: number; removed: number; before: string; after: string }
  selected: boolean
  /** Shown but not optional (e.g. "Create part X": the draft already exists). */
  locked?: boolean
  /** Custom part steps: the draft this step is about (the card shows its 3D preview). */
  partId?: string
}

export type ProposalStatus = 'pending' | 'applying' | 'applied' | 'undone' | 'discarded' | 'failed'

export interface Proposal {
  id: string
  steps: ProposedStep[]
  status: ProposalStatus
  /** Rule-check warnings found after applying (step 6.4). */
  warnings: CircuitProblem[]
  error?: string
  /** Set when applied: what Undo has to take back besides the project change. */
  projectChanged?: boolean
  savedPartIds?: string[]
}

export interface ChatEntry {
  id: string
  role: 'user' | 'assistant'
  text: string
  streaming?: boolean
  error?: string
  proposal?: Proposal
  /** Datasheets dropped on the input with this message (only names are kept in the chat). */
  attachments?: { name: string }[]
  /** Shown as a small grey line instead of a bubble (electrical check feedback). */
  note?: boolean
}
