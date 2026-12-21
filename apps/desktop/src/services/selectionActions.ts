import type { PartInstance, Wire } from '@cirku/project-format'
import { DUPLICATE_OFFSET_M, generateDuplicatePartName } from '@/services/partPlacement'
import type { TransformChange } from '@/services/selectionLayout'

/**
 * Whole-selection edits (Viewport Tools v1, ADR-064). Each builder returns the steps of ONE
 * `batch` command, so a multi-part action is a single undo step.
 */

export interface BatchStep {
  name: string
  input: unknown
}

/** Parts and the wires between them, copied by Ctrl+C or Duplicate. */
export interface SelectionSnapshot {
  parts: PartInstance[]
  /** Only wires whose two ends are both on copied parts. */
  wires: Wire[]
}

type ProjectLike = { parts: readonly PartInstance[]; wires: readonly Wire[] }

/** Deep copy so later edits to the project never change what is on the clipboard. */
export function snapshotSelection(project: ProjectLike, ids: readonly string[]): SelectionSnapshot {
  const wanted = new Set(ids)
  const parts = project.parts.filter((p) => wanted.has(p.id))
  const have = new Set(parts.map((p) => p.id))
  const wires = project.wires.filter(
    (w) => have.has(w.from.partInstanceId) && have.has(w.to.partInstanceId),
  )
  return structuredClone({ parts: [...parts], wires: [...wires] })
}

export function buildDeleteSteps(ids: readonly string[]): BatchStep[] {
  return ids.map((id) => ({ name: 'remove_part', input: { id } }))
}

/**
 * One `move_part` per change. A mounted board is skipped when `parts` is given: `move_part`
 * refuses it, and its host carries it (ADR-091), so a group move only moves the hosts.
 */
export function buildMoveSteps(
  changes: readonly TransformChange[],
  parts?: readonly Pick<PartInstance, 'id' | 'mount'>[],
): BatchStep[] {
  const mounted = new Set((parts ?? []).filter((p) => p.mount && !p.mount.ribbon).map((p) => p.id))
  return changes
    .filter((c) => !mounted.has(c.id))
    .map((c) => ({ name: 'move_part', input: { id: c.id, transform: c.transform } }))
}

export interface CopyPlan {
  steps: BatchStep[]
  /** The new part ids, in the order of `snapshot.parts`. */
  newIds: string[]
}

/**
 * Steps that add a copy of every snapshot part (offset `offsetM` along X) and of the wires
 * between them. `duplicate` copies parts still in the project; `paste` works from the
 * snapshot alone, so it also works after the originals were deleted.
 */
export function buildCopySteps(
  snapshot: SelectionSnapshot,
  existingParts: readonly Pick<PartInstance, 'name'>[],
  options: {
    mode: 'duplicate' | 'paste'
    offsetM?: number
    newId?: () => string
  },
): CopyPlan {
  const offset = options.offsetM ?? DUPLICATE_OFFSET_M
  const newId = options.newId ?? (() => crypto.randomUUID())
  const steps: BatchStep[] = []
  const idMap = new Map<string, string>()
  const taken: { name: string }[] = [...existingParts]

  snapshot.parts.forEach((part, i) => {
    const id = newId()
    idMap.set(part.id, id)
    const name = generateDuplicatePartName(part.name, taken)
    taken.push({ name })
    const [x, y, z] = part.transform.position
    const transform = {
      position: [Math.round((x + offset) * 1_000_000) / 1_000_000, y, z] as [
        number,
        number,
        number,
      ],
      rotation: [...part.transform.rotation] as [number, number, number, number],
      scale: part.transform.scale,
    }
    if (options.mode === 'duplicate') {
      steps.push({
        name: 'duplicate_part',
        input: { sourceId: part.id, newId: id, name, transform },
      })
    } else {
      // A pasted copy is never mounted (it is not at the host's header).
      const unmounted = structuredClone(part)
      delete unmounted.mount
      steps.push({
        name: 'restore_part',
        input: {
          part: { ...unmounted, id, name, transform },
          index: existingParts.length + i,
          wires: [],
          device: null,
        },
      })
    }
  })

  for (const wire of snapshot.wires) {
    const from = idMap.get(wire.from.partInstanceId)
    const to = idMap.get(wire.to.partInstanceId)
    if (!from || !to) continue
    steps.push({
      name: 'add_wire',
      input: {
        ...structuredClone(wire),
        id: newId(),
        from: { ...wire.from, partInstanceId: from },
        to: { ...wire.to, partInstanceId: to },
        // Bend points ride along with the copy: 2D bends are millimetres, 3D bends metres.
        bends: wire.bends.map(([bx, by]) => [bx + offset * 1000, by] as [number, number]),
        bends3d: wire.bends3d?.map(
          ([bx, by, bz]) => [bx + offset, by, bz] as [number, number, number],
        ),
      },
    })
  }
  return { steps, newIds: snapshot.parts.map((p) => idMap.get(p.id)!) }
}
