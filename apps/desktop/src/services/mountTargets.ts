import { partCatalog, type PartManifest } from '@cirku/parts'
import { MOUNT_HEADERS, getMountOffers, mountedTransform } from '@cirku/parts/mounting'
import type { PartInstance } from '@cirku/project-format'
import { yawRadFromQuat, type ViewportMountLink, type ViewportMountTarget } from '@cirku/scene'

type Catalog = ReadonlyMap<string, PartManifest>

/** A board that does not fit is put this far beside its host (same as Unmount, ADR-091). */
export const MOUNT_BESIDE_OFFSET_M = 0.08

/** "shield" from "Uno shield", "HAT" from "Pi HAT". */
function boardWord(label: string): string {
  return label.split(' ').at(-1) ?? 'board'
}

/** "Uno and Mega" from "the Uno and Mega". */
function fitsText(fits: string): string {
  return fits.replace(/^the /, '')
}

/**
 * While an expansion board is dragged from the parts panel: every part it could land on, with
 * what happens there (Phase 9 UI v1, section B). A part that is not a board (a breadboard, an LED)
 * is not listed, so the board places normally over it. Empty when the dragged part is not an
 * expansion board.
 */
export function computeMountTargets(
  placingPartId: string,
  parts: readonly PartInstance[],
  catalog: Catalog = partCatalog,
): ViewportMountTarget[] {
  const spec = catalog.get(placingPartId)?.mount
  if (!spec) return []
  const info = MOUNT_HEADERS[spec.header]
  const word = boardWord(info?.boardLabel ?? 'board')
  const fitsTip = info
    ? `This ${word} fits ${fitsText(info.fits)}`
    : `This ${word} does not fit here`

  const targets: ViewportMountTarget[] = []
  for (const host of parts) {
    const manifest = catalog.get(host.partId)
    const offer = getMountOffers(host.partId, catalog).find((o) => o.header === spec.header)
    const beside = mountedTransform(host, { origin: [MOUNT_BESIDE_OFFSET_M, 0, 0] })
    const common = {
      hostId: host.id,
      besidePosition: beside.position,
      besideYawRad: yawRadFromQuat(host.transform.rotation),
    }
    if (offer) {
      const taken = parts.find((p) => p.mount?.hostId === host.id && p.mount.header === spec.header)
      const pose = mountedTransform(host, offer)
      targets.push(
        taken
          ? {
              ...common,
              state: 'taken',
              tip: `${host.name} already has ${taken.name} on it`,
              pose,
            }
          : {
              ...common,
              state: 'fits',
              header: spec.header,
              tip: `Release to mount on ${host.name}`,
              pose,
            },
      )
      continue
    }
    const hostSpec = manifest?.mount
    const pose = mountedTransform(host, { origin: [0, 0, 0] })
    if (hostSpec && hostSpec.header === spec.header) {
      // Same kind of header, but this board has no pass-through sockets.
      targets.push({
        ...common,
        state: 'blocked',
        tip: `Nothing can stack on the ${manifest.name.toLowerCase()}`,
        pose,
      })
    } else if (hostSpec || manifest?.category === 'boards') {
      targets.push({ ...common, state: 'wrong', tip: fitsTip, pose })
    }
  }
  return targets
}

/** The mounted boards, for the scene: they follow their host while it is dragged. */
export function mountLinksOf(parts: readonly PartInstance[]): ViewportMountLink[] {
  return parts.flatMap((p) =>
    p.mount && !p.mount.ribbon ? [{ id: p.id, hostId: p.mount.hostId }] : [],
  )
}
