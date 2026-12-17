import {
  BufferGeometry,
  CircleGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineDashedMaterial,
  Line,
  LineLoop,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  DoubleSide,
} from 'three'

/**
 * Wi-Fi overlay in 3D (Network and Dashboard v1, section A): faint range rings on the floor under
 * a selected router (strong / weak / none) and, while running, a dotted line from each connected
 * device to its router coloured by signal (green → yellow → red).
 */
export interface ViewportNetworkRouter {
  readonly id: string
  readonly position: readonly [number, number, number]
  readonly txPowerDbm: number
  readonly selected: boolean
  readonly enabled: boolean
}

export interface ViewportNetworkLink {
  readonly from: readonly [number, number, number]
  readonly to: readonly [number, number, number]
  readonly rssiDbm: number
}

export interface ViewportNetworkOverlay {
  readonly routers: readonly ViewportNetworkRouter[]
  readonly links: readonly ViewportNetworkLink[]
  /** Floor height for the rings (metres). */
  readonly floorY?: number
}

/** Same radio model as sim-core's NetworkModel (ADR-042): free-space path loss, no walls. */
const PATH_LOSS_AT_1M_DB = 55
const PATH_LOSS_EXPONENT = 3
export const STRONG_RSSI_DBM = -67
export const WEAK_RSSI_DBM = -88

/** Distance (m) at which the signal falls to `rssiDbm` in open space. */
export function rangeForRssi(txPowerDbm: number, rssiDbm: number): number {
  return 10 ** ((txPowerDbm - PATH_LOSS_AT_1M_DB - rssiDbm) / (10 * PATH_LOSS_EXPONENT))
}

/** Signal colour: green at ≥ -60 dBm, yellow around -75, red at ≤ -88. */
export function signalColor(rssiDbm: number): string {
  if (rssiDbm >= -60) return '#22c55e'
  if (rssiDbm >= -75) return '#eab308'
  if (rssiDbm >= WEAK_RSSI_DBM) return '#f97316'
  return '#ef4444'
}

/**
 * A range ring on the floor. Rings are metres to tens of metres across while parts are
 * centimetres, so the band scales with the radius (1.5 %) to stay visible when zoomed out, and
 * `disc` adds a faint fill inside (the strong-signal zone).
 */
function ring(
  radius: number,
  color: string,
  y: number,
  x: number,
  z: number,
  opacity: number,
  disc = false,
) {
  const group = new Group()
  if (disc) {
    const inside = new Mesh(
      new CircleGeometry(radius, 96),
      new MeshBasicMaterial({
        color,
        transparent: true,
        opacity: opacity * 0.3,
        side: DoubleSide,
        depthWrite: false,
      }),
    )
    inside.rotation.x = -Math.PI / 2
    inside.position.set(x, y - 0.0005, z)
    inside.raycast = () => {}
    group.add(inside)
  }
  const band = Math.max(0.04, radius * 0.015)
  const fill = new Mesh(
    new RingGeometry(Math.max(0, radius - band), radius, 96),
    new MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: DoubleSide,
      depthWrite: false,
    }),
  )
  fill.rotation.x = -Math.PI / 2
  fill.position.set(x, y, z)
  fill.raycast = () => {}
  group.add(fill)
  const points: number[] = []
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2
    points.push(x + Math.cos(a) * radius, y + 0.002, z + Math.sin(a) * radius)
  }
  const geom = new BufferGeometry()
  geom.setAttribute('position', new Float32BufferAttribute(points, 3))
  const loop = new LineLoop(
    geom,
    new LineBasicMaterial({ color, transparent: true, opacity: Math.min(1, opacity * 4) }),
  )
  loop.raycast = () => {}
  group.add(loop)
  return group
}

export function createNetworkOverlayGroup(overlay: ViewportNetworkOverlay): Group {
  const root = new Group()
  root.name = 'cirku-network-overlay'
  const floorY = overlay.floorY ?? 0.002
  for (const r of overlay.routers) {
    if (!r.selected) continue
    const [x, , z] = r.position
    const strong = rangeForRssi(r.txPowerDbm, STRONG_RSSI_DBM)
    const weak = rangeForRssi(r.txPowerDbm, WEAK_RSSI_DBM)
    const dim = r.enabled ? 1 : 0.4
    root.add(ring(strong, '#22c55e', floorY, x, z, 0.35 * dim, true))
    root.add(ring(weak, '#eab308', floorY + 0.001, x, z, 0.25 * dim))
  }
  for (const link of overlay.links) {
    const geom = new BufferGeometry()
    geom.setAttribute('position', new Float32BufferAttribute([...link.from, ...link.to], 3))
    const line = new Line(
      geom,
      new LineDashedMaterial({
        color: signalColor(link.rssiDbm),
        dashSize: 0.04,
        gapSize: 0.03,
        transparent: true,
        opacity: 0.9,
      }),
    )
    line.computeLineDistances()
    line.raycast = () => {}
    root.add(line)
  }
  return root
}
