import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { Platform } from '@cirku/ui'
import { createProjectHost } from '@/services/projectHost'
import { applySteps, formatCheckFeedback } from '@/services/ai/applyService'
import { runAssistantTurn } from '@/services/ai/assistantService'
import { buildContext, type ContextSnapshot } from '@/services/ai/contextBuilder'
import { datasheetBlock, stripDocuments } from '@/services/ai/datasheet'
import { createTauriProvider } from '@/services/ai/tauriProvider'
import { useAiSettingsStore } from '@/stores/aiSettings'
import { useCustomPartDraftsStore } from '@/stores/customPartDrafts'
import { useCustomPartsStore } from '@/stores/customParts'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import type {
  AiProvider,
  ApiMessage,
  AssistantMode,
  ChatEntry,
  ContextChipId,
  Proposal,
} from '@/types/assistant'

/**
 * The assistant (6.3, 6.4, 6.6): chat state, context chips, and the proposed-change flow.
 * The model side is an `AiProvider` (Rust streaming in the app, a script in tests).
 */
export const useAssistantStore = defineStore('assistant', () => {
  const projectStore = useProjectStore()
  const editorStore = useEditorStore()
  const sim = useSimulationStore()
  const settings = useAiSettingsStore()
  const drafts = useCustomPartDraftsStore()
  const customParts = useCustomPartsStore()

  const mode = ref<AssistantMode>('explain')
  const entries = ref<ChatEntry[]>([])
  const chips = ref<ContextChipId[] | null>(null)
  const busy = ref(false)
  /** A datasheet PDF dropped on the input, sent with the next message (step 6.8). */
  const attachment = shallowRef<{ name: string; base64: string } | null>(null)
  const providerOverride = shallowRef<AiProvider | null>(null)
  let apiMessages: ApiMessage[] = []
  let notes: string[] = []
  let abort: AbortController | null = null
  let nextId = 1

  const activeChips = computed<ContextChipId[]>(() => {
    if (chips.value) return chips.value
    const defaults: ContextChipId[] = []
    if (editorStore.selectedPartIds.length > 0) defaults.push('selection')
    if (editorStore.problems.some((p) => p.severity === 'error')) defaults.push('compile')
    return defaults
  })

  function setProvider(provider: AiProvider | null) {
    providerOverride.value = provider
  }

  function setMode(next: AssistantMode) {
    mode.value = next
  }

  function removeChip(id: ContextChipId) {
    chips.value = activeChips.value.filter((c) => c !== id)
  }

  function addChip(id: ContextChipId) {
    if (!activeChips.value.includes(id)) chips.value = [...activeChips.value, id]
  }

  function snapshot(): ContextSnapshot {
    const project = projectStore.project
    const serialLines = Object.values(sim.serialLinesByBoardId).flat()
    // The Selection chip sends every selected part (Viewport Tools v1).
    const selectedIds = new Set(editorStore.selectedPartIds)
    const selected = project.parts.filter((p) => selectedIds.has(p.id))
    const selectedDevice = project.devices.find(
      (d) => d.partInstanceId === editorStore.selectedPartId,
    )
    return {
      selection: selected.map((p) => ({
        id: p.id,
        name: p.name,
        partId: p.partId,
        properties: p.properties,
      })),
      parts: project.parts.map((p) => ({ id: p.id, partId: p.partId, name: p.name })),
      wiring: project.wires.map((w) => ({
        id: w.id,
        from: `${w.from.partInstanceId}.${w.from.pinId}`,
        to: `${w.to.partInstanceId}.${w.to.pinId}`,
      })),
      serial: serialLines.map((l) => l.text),
      terminal: [],
      problems: editorStore.problems,
      code: project.files.filter(
        (f) =>
          !selectedDevice ||
          f.path === selectedDevice.mainFile ||
          f.path.startsWith(`${selectedDevice.partInstanceId}/`),
      ),
    }
  }

  function provider(platform: Platform): AiProvider {
    return providerOverride.value ?? createTauriProvider(platform)
  }

  function runnerFor(platform: Platform, access: 'read' | 'read-write') {
    return projectStore.createRunner(createProjectHost(platform), access, () => sim.isEditingLocked)
  }

  function update(id: string, patch: Partial<ChatEntry>) {
    entries.value = entries.value.map((e) => (e.id === id ? { ...e, ...patch } : e))
  }

  /** Streams one assistant turn for the pending API messages and shows it in the chat. */
  async function runTurn(platform: Platform) {
    const reply: ChatEntry = { id: `m${nextId++}`, role: 'assistant', text: '', streaming: true }
    entries.value = [...entries.value, reply]
    busy.value = true
    abort = new AbortController()
    try {
      const result = await runAssistantTurn({
        provider: provider(platform),
        runner: runnerFor(platform, mode.value === 'suggest' ? 'read-write' : 'read'),
        model: settings.model,
        mode: mode.value,
        history: apiMessages,
        project: () => projectStore.project,
        draftName: (id) => drafts.get(id)?.name,
        signal: abort.signal,
        onText: (delta) =>
          update(reply.id, {
            text: (entries.value.find((e) => e.id === reply.id)?.text ?? '') + delta,
          }),
      })
      // The datasheet is only needed for the turn it came with; later turns send a short note instead.
      apiMessages = stripDocuments([...apiMessages, ...result.messages])
      const proposal: Proposal | undefined = result.steps.length
        ? { id: `p${nextId++}`, steps: result.steps, status: 'pending', warnings: [] }
        : undefined
      update(reply.id, { streaming: false, proposal })
    } catch (e) {
      update(reply.id, { streaming: false, error: e instanceof Error ? e.message : String(e) })
      // The failed turn left no complete assistant message; drop the dangling user message.
    } finally {
      busy.value = false
      abort = null
    }
  }

  function attachDatasheet(file: { name: string; base64: string } | null) {
    attachment.value = file
  }

  async function send(platform: Platform, text: string) {
    const trimmed = text.trim()
    if (!trimmed || busy.value) return
    const doc = attachment.value
    attachment.value = null
    entries.value = [
      ...entries.value,
      {
        id: `m${nextId++}`,
        role: 'user',
        text: trimmed,
        ...(doc ? { attachments: [{ name: doc.name }] } : {}),
      },
    ]
    const context = buildContext(snapshot(), activeChips.value)
    const prefix = notes.length ? `${notes.join('\n')}\n\n` : ''
    notes = []
    const body = `${prefix}${context}\n\n${trimmed}`
    apiMessages = [
      ...apiMessages,
      {
        role: 'user',
        content: doc ? [datasheetBlock(doc.name, doc.base64), { type: 'text', text: body }] : body,
      },
    ]
    await runTurn(platform)
  }

  function proposalOf(entryId: string): Proposal | undefined {
    return entries.value.find((e) => e.id === entryId)?.proposal
  }

  function patchProposal(entryId: string, patch: Partial<Proposal>) {
    const proposal = proposalOf(entryId)
    if (proposal) update(entryId, { proposal: { ...proposal, ...patch } })
  }

  function toggleStep(entryId: string, stepId: string) {
    const proposal = proposalOf(entryId)
    if (!proposal || proposal.status !== 'pending') return
    if (proposal.steps.find((s) => s.id === stepId)?.locked) return
    patchProposal(entryId, {
      steps: proposal.steps.map((s) => (s.id === stepId ? { ...s, selected: !s.selected } : s)),
    })
  }

  /** Applies the selected steps as one AI undo step, then feeds new rule warnings back (6.4). */
  async function apply(platform: Platform, entryId: string, all: boolean) {
    const proposal = proposalOf(entryId)
    if (!proposal || proposal.status !== 'pending' || busy.value) return
    const steps = all ? proposal.steps : proposal.steps.filter((s) => s.selected)
    if (steps.length === 0) return
    patchProposal(entryId, { status: 'applying', error: undefined })
    const host = createProjectHost(platform)
    try {
      const result = await applySteps(
        runnerFor(platform, 'read-write'),
        steps,
        () => host.checkCircuit(),
        { removeSavedPart: async (id) => void (await customParts.remove(platform, id)) },
      )
      patchProposal(entryId, {
        status: 'applied',
        warnings: result.warnings,
        steps,
        projectChanged: result.projectChanged,
        savedPartIds: result.savedPartIds,
      })
      notes.push(
        `[Cirku] The user applied ${steps.length} of your ${proposal.steps.length} proposed steps.`,
      )
      if (result.warnings.length > 0) {
        entries.value = [
          ...entries.value,
          {
            id: `m${nextId++}`,
            role: 'user',
            text: 'Electrical check found warnings after applying.',
            note: true,
          },
        ]
        apiMessages = [
          ...apiMessages,
          { role: 'user', content: formatCheckFeedback(result.warnings) },
        ]
        notes = []
        await runTurn(platform)
      }
    } catch (e) {
      patchProposal(entryId, {
        status: 'pending',
        error: e instanceof Error ? e.message : String(e),
      })
    }
  }

  function discard(entryId: string) {
    const proposal = proposalOf(entryId)
    if (!proposal || proposal.status !== 'pending') return
    patchProposal(entryId, { status: 'discarded' })
    notes.push('[Cirku] The user discarded your proposed change card.')
  }

  /**
   * Undo an applied card: the project change is one undo step; parts it saved to My parts (new ones,
   * not replacements) are removed again.
   */
  async function undoApplied(platform?: Platform, entryId?: string) {
    const proposal = entryId ? proposalOf(entryId) : undefined
    if (!proposal || proposal.projectChanged !== false) projectStore.undo()
    if (platform) {
      for (const id of proposal?.savedPartIds ?? []) await customParts.remove(platform, id)
    }
    if (proposal) {
      patchProposal(entryId!, { status: 'undone', savedPartIds: [] })
      notes.push('[Cirku] The user undid the change you proposed.')
    }
  }

  function cancel() {
    abort?.abort()
  }

  function newChat() {
    abort?.abort()
    entries.value = []
    apiMessages = []
    notes = []
    chips.value = null
    attachment.value = null
    busy.value = false
  }

  return {
    mode,
    entries,
    busy,
    activeChips,
    attachment,
    attachDatasheet,
    setMode,
    setProvider,
    removeChip,
    addChip,
    send,
    toggleStep,
    apply,
    discard,
    undoApplied,
    cancel,
    newChat,
  }
})
