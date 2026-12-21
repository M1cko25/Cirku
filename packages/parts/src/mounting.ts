/**
 * Mounting expansion boards on hosts (9.10, ADR-091). Pure and deterministic, no Vite: used by the
 * Project API (snap, move with the host), the net solver (mount contacts, Problems) and headless
 * tests.
 *
 * A host offers **headers** (`arduino_r3` on the Uno and Mega, `pi_40pin` on a Pi later); an
 * expansion board declares in its `part.json` which header it plugs into (`mount.header`), which of
 * its pins join the host pin of the same id (`mount.headerPins`, renamed by `mount.pinMap`) and
 * whether it has female headers on top that re-expose them (`mount.passThrough`: a second board
 * can stack on it). The mount itself lives on the part instance (`mount: {hostId, header}`).
 */
import { SOCKET_HEADER_TOP_Y } from './socketHeaders'
import { isValidPartPin, type PartManifest, type PartMountSpec } from './types'

export type Vec3Tuple = [number, number, number]
export type QuatTuple = [number, number, number, number]

/** The part of a placed part the mounting code reads (structurally a project `PartInstance`). */
export interface MountablePart {
  readonly id: string
  readonly partId: string
  readonly name: string
  readonly transform: {
    readonly position: readonly [number, number, number]
    readonly rotation: readonly [number, number, number, number]
    readonly scale: number
  }
  readonly mount?:
    | { readonly hostId: string; readonly header: string; readonly ribbon?: boolean | undefined }
    | undefined
}

/** True when the part sits on its host and moves with it (a ribbon-cabled board does not). */
export function isRigidMount(part: Pick<MountablePart, 'mount'>): boolean {
  return part.mount !== undefined && part.mount.ribbon !== true
}

export interface MountHeaderInfo {
  /** What a board for this header is called ("Uno shield"). */
  readonly boardLabel: string
  /** Which hosts take it, for messages ("the Uno and Mega"). */
  readonly fits: string
  /** Signal voltage of the header in volts. */
  readonly voltage: number
}

/**
 * Header kinds. `arduino_r3` and the base-board headers (`esp32_devkit_30/38`, `nodemcu_30`, `esp32cam_mb`,
 * 9.13) and `pi_40pin` (the Pi 4 B and Pi 5, 9.14) have hosts.
 */
export const MOUNT_HEADERS: Readonly<Record<string, MountHeaderInfo>> = {
  arduino_r3: { boardLabel: 'Uno shield', fits: 'the Uno and Mega', voltage: 5 },
  pi_40pin: { boardLabel: 'Pi HAT', fits: 'the Pi 4 and Pi 5', voltage: 3.3 },
  // The 30-pin DevKit V1 also sits in the 38-pin base (ADR-093), so the base offers both headers.
  esp32_devkit_30: { boardLabel: 'ESP32 DevKit', fits: 'the ESP32 expansion base', voltage: 3.3 },
  esp32_devkit_38: { boardLabel: 'ESP32 DevKit (38-pin)', fits: 'the ESP32 expansion base', voltage: 3.3 },
  nodemcu_30: { boardLabel: 'ESP8266 NodeMCU', fits: 'the NodeMCU base board', voltage: 3.3 },
  esp32cam_mb: { boardLabel: 'ESP32-CAM', fits: 'the ESP32-CAM-MB USB base', voltage: 3.3 },
  // The Pi's camera (CSI) connector: a Pi Camera Module on its ribbon (9.1, ADR-095).
  pi_csi: { boardLabel: 'Pi camera', fits: 'the Pi 4 and Pi 5', voltage: 3.3 },
}

export interface MountOffer {
  readonly header: string
  /** Where a mounted board's origin sits, in the host's local coordinates (metres). */
  readonly origin: Vec3Tuple
  /** Signal voltage at this header in volts. */
  readonly voltage: number
}

/** Sockets of the base boards are 8.5 mm tall on a 1.6 mm board, like the Uno's (9.13, ADR-093). */
const BASE_SOCKET_ORIGIN: Vec3Tuple = [0, SOCKET_HEADER_TOP_Y, 0]

/**
 * Pi 4 B / Pi 5: a HAT's PCB underside sits 11 mm above the board top (2.5 mm header plastic + 8.5 mm
 * socket), its 65 mm length is flush with the Pi's left edge, so the HAT origin is 10 mm towards -X of
 * the Pi's centre. The Pi model rests on 2.5 mm spacers on a 1.6 mm board (tools/blender boards/pi.py).
 */
const PI_HAT_ORIGIN: Vec3Tuple = [-0.01, 0.0151, 0]

/** Where the Pi's camera (CSI) connector is, in the Pi's local coordinates (metres). */
const PI_CSI_ORIGIN: Vec3Tuple = [0.0145, 0.0115, -0.0145]

/** Hosts that always offer headers (not stackable boards: those come from their manifest). */
export const BUILTIN_MOUNT_OFFERS: Readonly<Record<string, readonly MountOffer[]>> = {
  uno: [{ header: 'arduino_r3', origin: [0, SOCKET_HEADER_TOP_Y, 0], voltage: 5 }],
  // A shield sits on the Mega's first 32 sockets: its R3 headers are 16.51 mm further along -X.
  mega2560: [{ header: 'arduino_r3', origin: [-0.01651, SOCKET_HEADER_TOP_Y, 0], voltage: 5 }],
  // Base boards (9.13): the DevKit's seating plane sits on the socket tops, its rows over the base's.
  // (a 38-pin DevKit part would add an `esp32_devkit_38` offer at the same origin)
  base_esp32_38: [{ header: 'esp32_devkit_30', origin: BASE_SOCKET_ORIGIN, voltage: 3.3 }],
  base_nodemcu: [{ header: 'nodemcu_30', origin: BASE_SOCKET_ORIGIN, voltage: 3.3 }],
  base_esp32cam_mb: [{ header: 'esp32cam_mb', origin: BASE_SOCKET_ORIGIN, voltage: 3.3 }],
  // Pi HATs (9.14, ADR-094)
  // The camera connector sits between the HDMI and audio ports; the camera ribbon is not rigid (ADR-095).
  pi4b: [
    { header: 'pi_40pin', origin: PI_HAT_ORIGIN, voltage: 3.3 },
    { header: 'pi_csi', origin: PI_CSI_ORIGIN, voltage: 3.3 },
  ],
  pi5: [
    { header: 'pi_40pin', origin: PI_HAT_ORIGIN, voltage: 3.3 },
    { header: 'pi_csi', origin: PI_CSI_ORIGIN, voltage: 3.3 },
  ],
}

/** Pins every board shares (power and reference): never a conflict. */
const COMMON_PIN = /^(5V(_\d+)?|3V3|VIN|GND(_\d+)?|IOREF|RESET|AREF|NC)$/

/** Headers a part offers: its built-in ones, plus the pass-through headers of an expansion board. */
export function getMountOffers(
  partId: string,
  catalog: ReadonlyMap<string, PartManifest>,
): readonly MountOffer[] {
  const builtin = BUILTIN_MOUNT_OFFERS[partId] ?? []
  const spec = catalog.get(partId)?.mount
  if (!spec?.passThrough) return builtin
  return [
    ...builtin,
    {
      header: spec.header,
      origin: [0, SOCKET_HEADER_TOP_Y, 0],
      // The pass-through header carries this board's own logic level.
      voltage: spec.voltage ?? MOUNT_HEADERS[spec.header]?.voltage ?? 5,
    },
  ]
}

/** The offer of `host` for `header`, if it has one. */
export function findMountOffer(
  hostPartId: string,
  header: string,
  catalog: ReadonlyMap<string, PartManifest>,
): MountOffer | undefined {
  return getMountOffers(hostPartId, catalog).find((o) => o.header === header)
}

/** True when the part is an expansion board (has a `mount` spec). */
export function isExpansionBoard(
  partId: string,
  catalog: ReadonlyMap<string, PartManifest>,
): boolean {
  return catalog.get(partId)?.mount !== undefined
}

function rotateByQuat(v: Vec3Tuple, q: readonly [number, number, number, number]): Vec3Tuple {
  const [x, y, z, w] = q
  // v' = v + 2w(q × v) + 2 q × (q × v)
  const tx = 2 * (y * v[2] - z * v[1])
  const ty = 2 * (z * v[0] - x * v[2])
  const tz = 2 * (x * v[1] - y * v[0])
  return [
    v[0] + w * tx + (y * tz - z * ty),
    v[1] + w * ty + (z * tx - x * tz),
    v[2] + w * tz + (x * ty - y * tx),
  ]
}

function round(v: number): number {
  return Math.abs(v) < 1e-9 ? 0 : Math.round(v * 1e9) / 1e9
}

/** World transform of a board mounted on `host` at `offer`: same orientation and scale, origin on the header. */
export function mountedTransform(
  host: Pick<MountablePart, 'transform'>,
  offer: Pick<MountOffer, 'origin'>,
): { position: Vec3Tuple; rotation: QuatTuple; scale: number } {
  const { position, rotation, scale } = host.transform
  const scaled: Vec3Tuple = [offer.origin[0] * scale, offer.origin[1] * scale, offer.origin[2] * scale]
  const [rx, ry, rz] = rotateByQuat(scaled, rotation)
  return {
    position: [round(position[0] + rx), round(position[1] + ry), round(position[2] + rz)],
    rotation: [rotation[0], rotation[1], rotation[2], rotation[3]],
    scale,
  }
}

export interface MountContact {
  readonly from: { readonly partInstanceId: string; readonly pinId: string }
  readonly to: { readonly partInstanceId: string; readonly pinId: string }
}

/** Host pin that own pin `pinId` of an expansion board is joined to. */
export function mountHostPin(spec: PartMountSpec, pinId: string): string {
  return spec.pinMap?.[pinId] ?? pinId
}

/** True when a mounted board's `header` really is one its host offers and its own spec asks for. */
function mountFits(
  part: MountablePart,
  host: MountablePart | undefined,
  catalog: ReadonlyMap<string, PartManifest>,
): host is MountablePart {
  if (!part.mount || !host) return false
  const spec = catalog.get(part.partId)?.mount
  if (!spec || spec.header !== part.mount.header) return false
  return findMountOffer(host.partId, part.mount.header, catalog) !== undefined
}

/**
 * The electrical contacts of every mounted board: each header pin of the board joins the host pin
 * (one net, no wires). A board on a host it does not fit makes no contacts (and is a Problem).
 */
export function computeMountContacts(
  parts: readonly MountablePart[],
  catalog: ReadonlyMap<string, PartManifest>,
): MountContact[] {
  const byId = new Map(parts.map((p) => [p.id, p]))
  const contacts: MountContact[] = []
  for (const part of parts) {
    if (!part.mount) continue
    const host = byId.get(part.mount.hostId)
    if (!mountFits(part, host, catalog)) continue
    const spec = catalog.get(part.partId)!.mount!
    const hostManifest = catalog.get(host.partId)
    for (const pinId of spec.headerPins) {
      const hostPin = mountHostPin(spec, pinId)
      if (hostManifest && !isValidPartPin(hostManifest, hostPin)) continue
      contacts.push({
        from: { partInstanceId: part.id, pinId },
        to: { partInstanceId: host.id, pinId: hostPin },
      })
    }
  }
  return contacts
}

/** Part ids mounted (directly or through a stack) on `hostId`, nearest first. */
export function mountedDescendants(parts: readonly MountablePart[], hostId: string): MountablePart[] {
  const out: MountablePart[] = []
  const seen = new Set<string>([hostId])
  let frontier = [hostId]
  while (frontier.length > 0) {
    const next: string[] = []
    for (const part of parts) {
      if (part.mount && frontier.includes(part.mount.hostId) && !seen.has(part.id)) {
        seen.add(part.id)
        out.push(part)
        next.push(part.id)
      }
    }
    frontier = next
  }
  return out
}

export type MountProblemCode = 'mount_wrong_host' | 'mount_voltage_mismatch' | 'mount_pin_conflict'

export interface MountProblem {
  readonly code: MountProblemCode
  readonly severity: 'error' | 'warning'
  readonly message: string
  /** Part instance ids involved (the mounted board first). */
  readonly partIds: readonly string[]
  /** `partId:pinId` of the pins involved (root host pins for a conflict). */
  readonly pins: readonly { readonly partInstanceId: string; readonly pinId: string }[]
}

function voltageLabel(v: number): string {
  return `${+v.toFixed(2)} V`
}

/** Root host pin a used pin of a mounted board ends up on, following a stack down to the base board. */
export function rootPin(
  part: MountablePart,
  pinId: string,
  byId: ReadonlyMap<string, MountablePart>,
  catalog: ReadonlyMap<string, PartManifest>,
): { partInstanceId: string; pinId: string } | null {
  let current = part
  let pin = pinId
  for (let depth = 0; depth < 16; depth++) {
    if (!current.mount) return { partInstanceId: current.id, pinId: pin }
    const host = byId.get(current.mount.hostId)
    if (!mountFits(current, host, catalog)) return null
    const spec = catalog.get(current.partId)!.mount!
    pin = mountHostPin(spec, pin)
    current = host
  }
  return null
}

/**
 * Problems of the mounted boards (ERC style): a board on a host it does not fit, a 3.3 V board on a
 * 5 V header (or the reverse) and two boards using one host pin for different jobs.
 */
export function checkMounts(
  parts: readonly MountablePart[],
  catalog: ReadonlyMap<string, PartManifest>,
): MountProblem[] {
  const mounted = parts.filter((p) => p.mount)
  if (mounted.length === 0) return []
  const byId = new Map(parts.map((p) => [p.id, p]))
  const problems: MountProblem[] = []
  const fitting: MountablePart[] = []

  for (const part of mounted) {
    const mount = part.mount!
    const host = byId.get(mount.hostId)
    const spec = catalog.get(part.partId)?.mount
    if (!host) {
      problems.push({
        code: 'mount_wrong_host',
        severity: 'error',
        message: `${part.name} is mounted on a part that is not in the project`,
        partIds: [part.id],
        pins: [],
      })
      continue
    }
    if (!spec) {
      problems.push({
        code: 'mount_wrong_host',
        severity: 'error',
        message: `${part.name} is not an expansion board and cannot be mounted on ${host.name}`,
        partIds: [part.id, host.id],
        pins: [],
      })
      continue
    }
    const offer = findMountOffer(host.partId, spec.header, catalog)
    if (spec.header !== mount.header || !offer) {
      const info = MOUNT_HEADERS[spec.header]
      problems.push({
        code: 'mount_wrong_host',
        severity: 'error',
        message: info
          ? `${part.name} is an ${info.boardLabel} and does not fit ${host.name}: ${info.boardLabel}s fit ${info.fits}`
          : `${part.name} does not fit ${host.name}`,
        partIds: [part.id, host.id],
        pins: [],
      })
      continue
    }
    fitting.push(part)
    const boardV = spec.voltage ?? 5
    if (Math.abs(boardV - offer.voltage) > 0.4) {
      problems.push({
        code: 'mount_voltage_mismatch',
        severity: 'warning',
        message: `${part.name} is a ${voltageLabel(boardV)} board on the ${voltageLabel(offer.voltage)} header of ${host.name}: the voltage does not match and can damage it`,
        partIds: [part.id, host.id],
        pins: [],
      })
    }
  }

  // Two boards using the same host pin for different jobs.
  interface Use {
    readonly part: MountablePart
    readonly job: string
    readonly shared: boolean
    readonly pin: { partInstanceId: string; pinId: string }
  }
  const usesByRoot = new Map<string, Use[]>()
  for (const part of fitting) {
    const spec = catalog.get(part.partId)!.mount!
    for (const [pinId, job] of Object.entries(spec.uses ?? {})) {
      const root = rootPin(part, pinId, byId, catalog)
      if (!root) continue
      const key = `${root.partInstanceId}:${root.pinId}`
      const list = usesByRoot.get(key) ?? []
      list.push({
        part,
        job,
        shared: COMMON_PIN.test(root.pinId) || (spec.shares ?? []).includes(pinId),
        pin: root,
      })
      usesByRoot.set(key, list)
    }
  }
  const pairs = new Map<string, { a: MountablePart; b: MountablePart; pins: string[]; refs: Use['pin'][] }>()
  for (const uses of usesByRoot.values()) {
    for (let i = 0; i < uses.length; i++) {
      for (let j = i + 1; j < uses.length; j++) {
        const a = uses[i]!
        const b = uses[j]!
        if (a.part.id === b.part.id) continue
        if (a.shared && b.shared) continue
        const [first, second] = a.part.id < b.part.id ? [a, b] : [b, a]
        const key = `${first.part.id}|${second.part.id}`
        const entry = pairs.get(key) ?? { a: first.part, b: second.part, pins: [], refs: [] }
        entry.pins.push(a.pin.pinId)
        entry.refs.push(a.pin)
        pairs.set(key, entry)
      }
    }
  }
  for (const { a, b, pins, refs } of pairs.values()) {
    problems.push({
      code: 'mount_pin_conflict',
      severity: 'warning',
      message: `${a.name} and ${b.name} both use ${pins.join(', ')}`,
      partIds: [a.id, b.id],
      pins: refs,
    })
  }
  return problems
}

export interface TransformLike {
  readonly position: readonly [number, number, number]
  readonly rotation: readonly [number, number, number, number]
  readonly scale: number
}

function quatMul(
  a: readonly [number, number, number, number],
  b: readonly [number, number, number, number],
): QuatTuple {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

/**
 * New world transforms of everything mounted (directly or stacked) on `rootId` when the root moves
 * from `from` to `to`: the same rigid motion (rotation, translation and uniform scale) is applied
 * to each board, so a stack follows its host. Keys are part ids.
 */
export function retargetMounted(
  parts: readonly MountablePart[],
  rootId: string,
  from: TransformLike,
  to: TransformLike,
): Map<string, { position: Vec3Tuple; rotation: QuatTuple; scale: number }> {
  const result = new Map<string, { position: Vec3Tuple; rotation: QuatTuple; scale: number }>()
  const [fx, fy, fz, fw] = from.rotation
  const delta = quatMul(to.rotation, [-fx, -fy, -fz, fw])
  const ratio = to.scale / from.scale
  for (const child of mountedDescendants(parts, rootId)) {
    if (child.mount?.ribbon) continue // a ribbon-cabled board stays where it is
    const rel: Vec3Tuple = [
      child.transform.position[0] - from.position[0],
      child.transform.position[1] - from.position[1],
      child.transform.position[2] - from.position[2],
    ]
    const [rx, ry, rz] = rotateByQuat(rel, delta)
    const q = quatMul(delta, child.transform.rotation)
    const n = Math.hypot(q[0], q[1], q[2], q[3]) || 1
    result.set(child.id, {
      position: [
        round(to.position[0] + rx * ratio),
        round(to.position[1] + ry * ratio),
        round(to.position[2] + rz * ratio),
      ],
      rotation: [round(q[0] / n), round(q[1] / n), round(q[2] / n), round(q[3] / n)],
      scale: child.transform.scale * ratio,
    })
  }
  return result
}
