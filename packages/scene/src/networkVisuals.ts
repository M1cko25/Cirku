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
  Vector2,
  type Material,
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
  /**
   * Floor rectangle of the room (imported room models). Rings keep their real-world radius but
   * fade outside it, so a 30 m ring does not swamp a 4 m room. None: no fade.
   */
  readonly roomBounds?: RoomBounds | null
}

export interface RoomBounds {
  readonly minX: number
  readonly maxX: number
  readonly minZ: number
  readonly maxZ: number
}

/** Opacity factor outside the room, reached `ROOM_FADE_M` past the walls. */
export const ROOM_OUTSIDE_OPACITY = 0.2
export const ROOM_FADE_M = 0.5

/** Opacity factor at floor point (x, z): 1 inside the room, easing to ROOM_OUTSIDE_OPACITY. */
export function roomFadeFactor(x: number, z: number, room: RoomBounds | null | undefined): number {
  if (!room) return 1
  const dx = Math.max(room.minX - x, x - room.maxX, 0)
  const dz = Math.max(room.minZ - z, z - room.maxZ, 0)
  const t = Math.min(1, Math.hypot(dx, dz) / ROOM_FADE_M)
  const smooth = t * t * (3 - 2 * t)
  return 1 - (1 - ROOM_OUTSIDE_OPACITY) * smooth
}

/** Same fade as `roomFadeFactor`, per pixel, for basic (mesh / line) materials. */
function fadeOutsideRoom<M extends Material>(material: M, room: RoomBounds | null | undefined): M {
  if (!room) return material
  material.userData.roomFade = room
  material.customProgramCacheKey = () => 'cirku-room-fade'
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRoomMin = { value: new Vector2(room.minX, room.minZ) }
    shader.uniforms.uRoomMax = { value: new Vector2(room.maxX, room.maxZ) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vCirkuXZ;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvCirkuXZ = (modelMatrix * vec4(transformed, 1.0)).xz;',
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vCirkuXZ;\nuniform vec2 uRoomMin;\nuniform vec2 uRoomMax;',
      )
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        `vec4 diffuseColor = vec4( diffuse, opacity );
{
  vec2 outside = max(max(uRoomMin - vCirkuXZ, vCirkuXZ - uRoomMax), 0.0);
  diffuseColor.a *= mix(1.0, ${ROOM_OUTSIDE_OPACITY.toFixed(2)}, smoothstep(0.0, ${ROOM_FADE_M.toFixed(2)}, length(outside)));
}`,
      )
  }
  return material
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
  room: RoomBounds | null | undefined,
  disc = false,
) {
  const group = new Group()
  if (disc) {
    const inside = new Mesh(
      new CircleGeometry(radius, 96),
      fadeOutsideRoom(
        new MeshBasicMaterial({
          color,
          transparent: true,
          opacity: opacity * 0.3,
          side: DoubleSide,
          depthWrite: false,
        }),
        room,
      ),
    )
    inside.rotation.x = -Math.PI / 2
    inside.position.set(x, y - 0.0005, z)
    inside.raycast = () => {}
    group.add(inside)
  }
  const band = Math.max(0.04, radius * 0.015)
  const fill = new Mesh(
    new RingGeometry(Math.max(0, radius - band), radius, 96),
    fadeOutsideRoom(
      new MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: DoubleSide,
        depthWrite: false,
      }),
      room,
    ),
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
    fadeOutsideRoom(
      new LineBasicMaterial({ color, transparent: true, opacity: Math.min(1, opacity * 4) }),
      room,
    ),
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
    const room = overlay.roomBounds
    root.add(ring(strong, '#22c55e', floorY, x, z, 0.35 * dim, room, true))
    root.add(ring(weak, '#eab308', floorY + 0.001, x, z, 0.25 * dim, room))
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
