import { DUPLICATE_OFFSET_M } from '@/services/partPlacement'
import {
  buildCopySteps,
  buildDeleteSteps,
  buildMoveSteps,
  snapshotSelection,
} from '@/services/selectionActions'
import {
  alignParts,
  distributeEvenly,
  moveGroupCentreTo,
  type AlignMode,
  type TransformChange,
} from '@/services/selectionLayout'
import type { useEditorStore } from '@/stores/editor'
import type { useProjectStore } from '@/stores/project'

type EditorStore = ReturnType<typeof useEditorStore>
type ProjectStore = ReturnType<typeof useProjectStore>

/**
 * Whole-selection commands (Viewport Tools v1). Each runs ONE `batch`, so one Ctrl+Z undoes it.
 * Shortcuts, the toolbar and the multi-select Inspector all call these.
 */

export function selectedParts(project: ProjectStore, editor: EditorStore) {
  const ids = new Set(editor.selectedPartIds)
  return project.project.parts.filter((p) => ids.has(p.id))
}

/** Selected parts that can be moved on their own: a mounted board goes with its host (ADR-091). */
function movableSelection(project: ProjectStore, editor: EditorStore) {
  return selectedParts(project, editor).filter((p) => !p.mount || p.mount.ribbon)
}

export function deleteSelection(project: ProjectStore, editor: EditorStore): void {
  if (editor.selectedPartIds.length === 0) return
  project.run('batch', { steps: buildDeleteSteps(editor.selectedPartIds) })
  editor.clearPartSelection()
}

export function duplicateSelection(project: ProjectStore, editor: EditorStore): void {
  if (editor.selectedPartIds.length === 0) return
  const snapshot = snapshotSelection(project.project, editor.selectedPartIds)
  const plan = buildCopySteps(snapshot, project.project.parts, { mode: 'duplicate' })
  if (plan.steps.length === 0) return
  project.run('batch', { steps: plan.steps })
  editor.setPartSelection(plan.newIds)
}

export function copySelection(project: ProjectStore, editor: EditorStore): boolean {
  if (editor.selectedPartIds.length === 0) return false
  editor.setPartClipboard(snapshotSelection(project.project, editor.selectedPartIds))
  return true
}

export function pasteClipboard(project: ProjectStore, editor: EditorStore): boolean {
  const clipboard = editor.partClipboard
  if (!clipboard) return false
  // Each paste steps further to the side so repeated pastes do not stack.
  const offsetM = DUPLICATE_OFFSET_M * (editor.partClipboardPastes + 1)
  const plan = buildCopySteps(clipboard, project.project.parts, { mode: 'paste', offsetM })
  if (plan.steps.length === 0) return false
  project.run('batch', { steps: plan.steps })
  editor.notePartClipboardPasted()
  editor.setPartSelection(plan.newIds)
  return true
}

function runChanges(project: ProjectStore, changes: TransformChange[]): void {
  if (changes.length === 0) return
  project.run('batch', { steps: buildMoveSteps(changes, project.project.parts) })
}

export function alignSelection(project: ProjectStore, editor: EditorStore, mode: AlignMode): void {
  runChanges(project, alignParts(movableSelection(project, editor), mode))
}

export function distributeSelection(project: ProjectStore, editor: EditorStore): void {
  runChanges(project, distributeEvenly(movableSelection(project, editor)))
}

/** Move the whole selection so its centre is at `target` (metres; leave an axis out to keep it). */
export function moveSelectionCentreTo(
  project: ProjectStore,
  editor: EditorStore,
  target: Partial<Record<'x' | 'y' | 'z', number>>,
): void {
  runChanges(project, moveGroupCentreTo(movableSelection(project, editor), target))
}
