import { partCatalog, type PartManifest } from '@cirku/parts'
import { checkMounts, mountedDescendants, rootPin, type MountablePart } from '@cirku/parts/mounting'
import { getPartBaseLabel } from '@/services/partPlacement'
import type { MountInspectorModel, MountPinUse, MountStackLayer } from '@/types/mounting'

type Catalog = ReadonlyMap<string, PartManifest>

/** The part at the bottom of the stack `part` belongs to (the part itself when it is not mounted). */
export function stackRoot(parts: readonly MountablePart[], part: MountablePart): MountablePart {
  const byId = new Map(parts.map((p) => [p.id, p]))
  let current = part
  for (let depth = 0; depth < 16; depth++) {
    const host = current.mount ? byId.get(current.mount.hostId) : undefined
    if (!host) return current
    current = host
  }
  return current
}

/**
 * What the inspector shows for a part that is mounted or carries mounted boards (Phase 9 UI v1,
 * section B): where it sits, the whole stack, the pins it uses and which of them clash.
 */
export function buildMountInspectorModel(
  part: MountablePart,
  parts: readonly MountablePart[],
  catalog: Catalog = partCatalog,
): MountInspectorModel {
  const byId = new Map(parts.map((p) => [p.id, p]))
  const labelOf = (p: MountablePart) => getPartBaseLabel(p.partId, catalog.get(p.partId)?.name)
  const host = part.mount ? byId.get(part.mount.hostId) : undefined

  const root = stackRoot(parts, part)
  const above = mountedDescendants(parts, root.id)
  const layers: MountStackLayer[] =
    above.length === 0
      ? []
      : [root, ...above].map((p) => ({
          id: p.id,
          name: p.name,
          label: labelOf(p),
          current: p.id === part.id,
        }))

  const problems = part.mount
    ? checkMounts(parts, catalog).filter((p) => p.partIds.includes(part.id))
    : []
  const conflicts = problems.filter((p) => p.code === 'mount_pin_conflict')

  const spec = catalog.get(part.partId)?.mount
  const pinsUsed: MountPinUse[] = []
  if (part.mount && spec?.uses) {
    for (const [pinId, job] of Object.entries(spec.uses)) {
      const root = rootPin(part, pinId, byId, catalog)
      const clash = root
        ? conflicts.find((c) =>
            c.pins.some((r) => r.partInstanceId === root.partInstanceId && r.pinId === root.pinId),
          )
        : undefined
      pinsUsed.push({
        pinId,
        job,
        conflict: clash
          ? {
              message: clash.message,
              withNames: clash.partIds
                .filter((id) => id !== part.id)
                .map((id) => byId.get(id)?.name ?? id),
            }
          : null,
      })
    }
  }

  return {
    mountedOn: host ? { id: host.id, name: host.name, label: labelOf(host) } : null,
    stack: layers,
    pinsUsed,
    boardLabel: labelOf(part),
    otherProblems: problems.filter((p) => p.code !== 'mount_pin_conflict').map((p) => p.message),
  }
}

/** "D10 CS, D11 MOSI" for the pins-used line. */
export function formatPinsUsed(pins: readonly MountPinUse[]): string {
  return pins.map((p) => `${p.pinId} ${p.job}`).join(', ')
}
