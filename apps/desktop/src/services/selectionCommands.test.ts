import { describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { LAYOUT_STORAGE_KEY } from '@/services/layoutStorage'
import {
  alignSelection,
  copySelection,
  deleteSelection,
  distributeSelection,
  duplicateSelection,
  pasteClipboard,
} from '@/services/selectionCommands'
import { buildMoveSteps } from '@/services/selectionActions'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

function setup() {
  localStorage.removeItem(LAYOUT_STORAGE_KEY)
  setActivePinia(createPinia())
  const project = useProjectStore()
  const editor = useEditorStore()
  const add = (id: string, x: number, z = 0) =>
    project.run('add_part', {
      id,
      partId: 'uno',
      name: id,
      transform: { position: [x, 0, z], rotation: [0, 0, 0, 1], scale: 1 },
    })
  // Two Unos wired to each other, a third Uno on its own.
  add('u1', 0)
  add('u2', 0.3)
  add('u3', 0.6, 0.2)
  project.run('add_wire', {
    id: 'w12',
    from: { partInstanceId: 'u1', pinId: 'D13' },
    to: { partInstanceId: 'u2', pinId: 'D2' },
    color: '#eab308',
    bends: [],
  })
  project.run('add_wire', {
    id: 'w23',
    from: { partInstanceId: 'u2', pinId: 'D3' },
    to: { partInstanceId: 'u3', pinId: 'D4' },
    color: '#22c55e',
    bends: [],
  })
  return { project, editor }
}

describe('group move and rotate', () => {
  it('moving several parts through one batch is a single undo step', () => {
    const { project } = setup()
    const before = project.project.parts.map((p) => p.transform.position[0])
    const t = (x: number) => ({
      position: [x, 0, 0] as [number, number, number],
      rotation: [0, 0.7071, 0, 0.7071] as [number, number, number, number],
      scale: 1,
    })
    project.run('batch', {
      steps: buildMoveSteps([
        { id: 'u1', transform: t(0.1) },
        { id: 'u2', transform: t(0.4) },
      ]),
    })
    expect(project.project.parts.map((p) => p.transform.position[0])).toEqual([0.1, 0.4, 0.6])
    expect(project.project.parts[0]?.transform.rotation[1]).toBeCloseTo(0.7071, 4)

    project.undo()
    expect(project.project.parts.map((p) => p.transform.position[0])).toEqual(before)
    expect(project.project.parts[0]?.transform.rotation).toEqual([0, 0, 0, 1])
    // The undo removed the whole move: the next undo is the earlier add_wire, not half a move.
    expect(project.project.wires).toHaveLength(2)
    project.undo()
    expect(project.project.wires).toHaveLength(1)
  })
})

describe('group move with mounted boards', () => {
  const t = (x: number, z = 0) => ({
    position: [x, 0, z] as [number, number, number],
    rotation: [0, 0, 0, 1] as [number, number, number, number],
    scale: 1,
  })

  it('moves only the host: the mounted board is skipped and goes with it, in one undo step', () => {
    const { project } = setup()
    project.run('add_part', {
      id: 's1',
      partId: 'shield_lcd_keypad',
      name: 'Shield',
      transform: t(0),
      mountOn: { hostId: 'u1' },
    })
    const shieldBefore = project.project.parts.find((p) => p.id === 's1')!.transform.position
    const steps = buildMoveSteps(
      [
        { id: 'u1', transform: t(0.1) },
        // What the scene reports for a board dragged in the group: the same rigid move.
        {
          id: 's1',
          transform: { ...t(0.1), position: [shieldBefore[0] + 0.1, shieldBefore[1], 0] },
        },
      ],
      project.project.parts,
    )
    expect(steps.map((x) => (x.input as { id: string }).id)).toEqual(['u1'])
    project.run('batch', { steps })
    const shield = project.project.parts.find((p) => p.id === 's1')!
    expect(shield.mount?.hostId).toBe('u1')
    expect(shield.transform.position[0]).toBeCloseTo(shieldBefore[0] + 0.1, 6)
    project.undo()
    expect(project.project.parts.find((p) => p.id === 's1')!.transform.position[0]).toBeCloseTo(
      shieldBefore[0],
      6,
    )
  })

  it('align leaves a mounted board out and does not fail', () => {
    const { project, editor } = setup()
    project.run('add_part', {
      id: 's1',
      partId: 'shield_proto',
      name: 'Proto',
      transform: t(0),
      mountOn: { hostId: 'u1' },
    })
    editor.setPartSelection(['u1', 'u2', 'u3', 's1'])
    alignSelection(project, editor, 'front')
    expect(project.project.parts.find((p) => p.id === 'u1')!.transform.position[2]).toBe(0.2)
    expect(project.project.parts.find((p) => p.id === 's1')!.transform.position[2]).toBeCloseTo(0.2)
    expect(project.project.parts.find((p) => p.id === 's1')!.mount?.hostId).toBe('u1')
  })
})

describe('align and distribute commands', () => {
  it('align runs as one undo step', () => {
    const { project, editor } = setup()
    editor.setPartSelection(['u1', 'u2', 'u3'])
    alignSelection(project, editor, 'front')
    expect(project.project.parts.map((p) => p.transform.position[2])).toEqual([0.2, 0.2, 0.2])
    project.undo()
    expect(project.project.parts.map((p) => p.transform.position[2])).toEqual([0, 0, 0.2])
  })

  it('distribute spaces the middle part and is one undo step', () => {
    const { project, editor } = setup()
    editor.setPartSelection(['u1', 'u2', 'u3'])
    distributeSelection(project, editor)
    expect(project.project.parts[1]?.transform.position[0]).toBe(0.3)
    project.run('move_part', {
      id: 'u2',
      transform: { position: [0.5, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    })
    distributeSelection(project, editor)
    expect(project.project.parts[1]?.transform.position[0]).toBe(0.3)
    project.undo()
    expect(project.project.parts[1]?.transform.position[0]).toBe(0.5)
  })
})

describe('delete, duplicate and copy/paste of a multi-selection', () => {
  it('delete removes every selected part and their wires in one undo step', () => {
    const { project, editor } = setup()
    editor.setPartSelection(['u1', 'u2'])
    deleteSelection(project, editor)
    expect(project.project.parts.map((p) => p.id)).toEqual(['u3'])
    expect(project.project.wires).toHaveLength(0)
    expect(editor.selectedPartIds).toEqual([])

    project.undo()
    expect(project.project.parts.map((p) => p.id).sort()).toEqual(['u1', 'u2', 'u3'])
    expect(project.project.wires.map((w) => w.id).sort()).toEqual(['w12', 'w23'])
  })

  it('duplicate copies the parts and only the wires between them, selects the copies, one undo', () => {
    const { project, editor } = setup()
    editor.setPartSelection(['u1', 'u2'])
    duplicateSelection(project, editor)

    expect(project.project.parts).toHaveLength(5)
    expect(editor.selectedPartIds).toHaveLength(2)
    const copies = project.project.parts.filter((p) => editor.selectedPartIds.includes(p.id))
    expect(copies[0]?.transform.position[0]).toBeCloseTo(0.02, 6)

    // 2 originals + one new wire between the copies; w23 leaves the selection, so it is not copied.
    expect(project.project.wires).toHaveLength(3)
    const copyWire = project.project.wires.find((w) => !['w12', 'w23'].includes(w.id))!
    expect(editor.selectedPartIds).toContain(copyWire.from.partInstanceId)
    expect(editor.selectedPartIds).toContain(copyWire.to.partInstanceId)
    expect(copyWire.from.pinId).toBe('D13')
    expect(copyWire.to.pinId).toBe('D2')

    project.undo()
    expect(project.project.parts).toHaveLength(3)
    expect(project.project.wires).toHaveLength(2)
  })

  it('copy then paste works after the originals were deleted, and repeated pastes do not stack', () => {
    const { project, editor } = setup()
    editor.setPartSelection(['u1', 'u2'])
    expect(copySelection(project, editor)).toBe(true)
    deleteSelection(project, editor)
    expect(project.project.parts).toHaveLength(1)

    expect(pasteClipboard(project, editor)).toBe(true)
    expect(project.project.parts).toHaveLength(3)
    expect(project.project.wires).toHaveLength(1)
    const first = project.project.parts.find((p) => editor.selectedPartIds.includes(p.id))!
    expect(first.transform.position[0]).toBeCloseTo(0.02, 6)

    pasteClipboard(project, editor)
    expect(project.project.parts).toHaveLength(5)
    const second = project.project.parts.find((p) => editor.selectedPartIds.includes(p.id))!
    expect(second.transform.position[0]).toBeCloseTo(0.04, 6)

    project.undo()
    expect(project.project.parts).toHaveLength(3)
  })

  it('pasting with an empty clipboard or copying with no selection does nothing', () => {
    const { project, editor } = setup()
    expect(pasteClipboard(project, editor)).toBe(false)
    expect(copySelection(project, editor)).toBe(false)
    expect(project.project.parts).toHaveLength(3)
  })
})
