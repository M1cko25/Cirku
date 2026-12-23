import {
  CANDLE_HEIGHT_M,
  CANDLE_WIDTH_M,
  burningWidthM,
  DEFAULT_FIRE_ROOM_M,
  firePowerKw,
  fireWidthM,
  flameHeightM,
  SMOKE_SOURCE_WIDTH_M,
  spreadReachM,
  type BurnMaterial,
  type FireBox,
  type FireItem,
  type FireKind,
} from '@cirku/project-format'
import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CustomBlending,
  CylinderGeometry,
  DataTexture,
  DoubleSide,
  EdgesGeometry,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  OneFactor,
  PlaneGeometry,
  PointLight,
  RedFormat,
  RepeatWrapping,
  RingGeometry,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector3,
  ZeroFactor,
} from 'three'
import type { Vec3 } from './camera'
import type { GraphicsLevel } from './graphics'

/**
 * Candles, fires, smoke and burnable boxes in the 3D view (Fire and Smoke Simulation v1, ADR-106).
 * The simulation gives the numbers; nothing here changes them. All flames are one draw call and all
 * smoke is another one, and the graphics card moves the puffs, so a burning room costs the same
 * however many fires there are.
 */

export interface ViewportFireItemState {
  readonly burning: boolean
  readonly level: number
  readonly smoke: number
  readonly heat: number
  readonly burnt: boolean
}

export interface ViewportFireState {
  readonly items: Readonly<Record<string, ViewportFireItemState>>
  readonly ceilingPpm: number
  readonly tablePpm: number
}

export interface ViewportFire {
  readonly items: readonly FireItem[]
  /** Burnable boxes and burnable models, from `fireBoxes(project)`. */
  readonly boxes: readonly FireBox[]
  readonly roomM?: readonly [number, number, number]
  /** The running simulation; null shows everything unlit and unburnt. */
  readonly state: ViewportFireState | null
  /** Flames and smoke stand still while paused. */
  readonly paused: boolean
  readonly selectedItemId: string | null
}

/** Puffs for the whole scene, however many fires there are. They add up to 600, 400 and 120. */
export const FIRE_PUFFS: Readonly<
  Record<GraphicsLevel, { flames: number; smoke: number; haze: number }>
> = {
  high: { flames: 96, smoke: 400, haze: 104 },
  medium: { flames: 64, smoke: 256, haze: 80 },
  low: { flames: 24, smoke: 64, haze: 32 },
}
/** Largest puff, as a share of half the picture height: big see-through shapes cost the most. */
const MAX_PUFF_NDC: Readonly<Record<GraphicsLevel, number>> = { high: 0.45, medium: 0.4, low: 0.3 }
const MAX_FLAMES_PER_FIRE = 14
const MAX_SMOKE_PER_FIRE = 110
/** Seconds a puff lives: up to the ceiling and then along it. */
const PUFF_LIFE_S = 5
const NEVER = 1e9

const ACCENT = '#e0501f'
const CHARRED = new Color('#17130f')
const BOX_COLORS: Readonly<Record<BurnMaterial, string>> = {
  paper: '#e6dcc3',
  wood: '#b98a55',
  fabric: '#7d8fb3',
}
const PLAIN_BOX = '#b4bac4'

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/** Evenly spread and the same every time. */
const spread = (i: number, step: number) => (i * step) % 1

const noRaycast = () => {}

function disposeTree(root: Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as Mesh
    mesh.geometry?.dispose()
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of materials as Material[]) m?.dispose()
  })
}

/** How black something is: 0 untouched, 1 burnt out. */
export function charOf(state: ViewportFireItemState | undefined): number {
  if (!state) return 0
  if (state.burnt) return 1
  if (state.burning) return 0.8
  return clamp(state.heat, 0, 1) * 0.55
}

// --- Darkening of imported models ------------------------------------------------------------

interface CharredMaterial {
  readonly original: Material | Material[]
  readonly own: Material[]
  readonly colors: (Color | null)[]
}
const charred = new WeakMap<Mesh, CharredMaterial>()

/** Darkens a model. Its materials are shared with its other copies, so it gets its own ones. */
export function setModelCharred(root: Object3D, amount: number): void {
  root.traverse((obj) => {
    const mesh = obj as Mesh
    if (!mesh.isMesh) return
    let entry = charred.get(mesh)
    if (amount <= 0) {
      if (!entry) return
      mesh.material = entry.original
      for (const m of entry.own) m.dispose()
      charred.delete(mesh)
      return
    }
    if (!entry) {
      const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      const own = list.map((m) => m.clone())
      entry = {
        original: mesh.material,
        own,
        colors: own.map((m) => (m as MeshStandardMaterial).color?.clone() ?? null),
      }
      charred.set(mesh, entry)
      mesh.material = Array.isArray(mesh.material) ? own : own[0]!
    }
    entry.own.forEach((m, i) => {
      const base = entry.colors[i]
      if (base) (m as MeshStandardMaterial).color.copy(base).lerp(CHARRED, amount)
    })
  })
}

// --- The things on the floor -----------------------------------------------------------------

interface ItemVisual {
  readonly key: string
  readonly group: Group
  readonly body?: MeshStandardMaterial
  readonly bodyColor?: Color
}

/** Never drawn, but a click hits it: flames are easier to aim at than a few logs. */
function hitVolume(width: number, height: number, depth = width): Mesh {
  const mesh = new Mesh(new BoxGeometry(width, height, depth), new MeshBasicMaterial())
  mesh.position.y = height / 2
  mesh.visible = false
  return mesh
}

function createCandle(): Group {
  const group = new Group()
  const r = CANDLE_WIDTH_M / 2
  const wax = new Mesh(
    new CylinderGeometry(r, r, CANDLE_HEIGHT_M - 0.008, 24),
    new MeshStandardMaterial({ color: '#f3ead2', roughness: 0.55 }),
  )
  wax.position.y = (CANDLE_HEIGHT_M - 0.008) / 2
  wax.castShadow = true
  const wick = new Mesh(
    new CylinderGeometry(0.0009, 0.0009, 0.012, 6),
    new MeshStandardMaterial({ color: '#2b2520', roughness: 1 }),
  )
  wick.position.y = CANDLE_HEIGHT_M - 0.003
  const dish = new Mesh(
    new CylinderGeometry(r * 1.9, r * 1.6, 0.004, 28),
    new MeshStandardMaterial({ color: '#8d969f', roughness: 0.4, metalness: 0.6 }),
  )
  dish.position.y = 0.002
  group.add(wax, wick, dish, hitVolume(0.05, CANDLE_HEIGHT_M + 0.03))
  return group
}

/** A few charred logs laid as a star. */
function createLogs(widthM: number): Group {
  const group = new Group()
  const bark = new MeshStandardMaterial({ color: '#4a3425', roughness: 1 })
  const radius = widthM * 0.07
  for (let i = 0; i < 5; i++) {
    const log = new Mesh(new CylinderGeometry(radius * 0.8, radius, widthM * 0.9, 9), bark)
    log.rotation.set(Math.PI / 2, (i * Math.PI) / 5, 0, 'YXZ')
    log.position.y = radius * (1 + 0.55 * i)
    log.castShadow = true
    group.add(log)
  }
  const ash = new Mesh(
    new CylinderGeometry(widthM * 0.5, widthM * 0.52, 0.004, 32),
    new MeshStandardMaterial({ color: '#3a3836', roughness: 1 }),
  )
  ash.position.y = 0.002
  ash.receiveShadow = true
  group.add(ash, hitVolume(widthM, widthM * 0.7))
  return group
}

function createSmokeDish(): Group {
  const group = new Group()
  const r = SMOKE_SOURCE_WIDTH_M / 2
  const dish = new Mesh(
    new CylinderGeometry(r, r * 0.7, 0.016, 32, 1, true),
    new MeshStandardMaterial({
      color: '#7a828c',
      roughness: 0.35,
      metalness: 0.7,
      side: DoubleSide,
    }),
  )
  dish.position.y = 0.008
  dish.castShadow = true
  const ember = new Mesh(
    new CylinderGeometry(r * 0.85, r * 0.7, 0.01, 24),
    new MeshStandardMaterial({ color: '#2a2624', roughness: 1 }),
  )
  ember.position.y = 0.006
  group.add(dish, ember, hitVolume(r * 2, 0.05))
  return group
}

function createBox(box: FireBox): Omit<ItemVisual, 'key'> {
  const group = new Group()
  const [w, h, d] = boxSize(box)
  const color = new Color(box.burn ? BOX_COLORS[box.burn.material] : PLAIN_BOX)
  const body = new MeshStandardMaterial({ color, roughness: 0.9 })
  const geometry = new BoxGeometry(w, h, d)
  const mesh = new Mesh(geometry, body)
  mesh.position.y = h / 2
  mesh.castShadow = true
  mesh.receiveShadow = true
  const edges = new LineSegments(
    new EdgesGeometry(geometry),
    new LineBasicMaterial({ color: '#2b241d', transparent: true, opacity: 0.35 }),
  )
  edges.position.y = h / 2
  edges.raycast = noRaycast
  group.add(mesh, edges)
  return { group, body, bodyColor: color }
}

function boxSize(box: FireBox): Vec3 {
  return [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]]
}

// --- Flames and smoke ------------------------------------------------------------------------

/** Turns a quad to the camera and keeps it from filling the picture. */
const BILLBOARD = /* glsl */ `
  uniform float uMaxNdc;
  // Size as it is drawn: at most uMaxNdc of the picture height, whatever the camera distance.
  vec2 limited(vec2 size, float dist) {
    float ndc = 0.5 * max(size.x, size.y) * projectionMatrix[1][1] / max(dist, 1e-3);
    return size * min(1.0, uMaxNdc / max(ndc, 1e-5));
  }
  const vec4 NOWHERE = vec4(2.0, 2.0, 2.0, 1.0);
`

const FLAME_VERTEX = /* glsl */ `
  attribute vec3 aBase;
  attribute vec4 aShape; // width, height, seed, glow
  varying vec2 vUv;
  varying float vSeed;
  varying float vGlow;
  varying float vFade;
  uniform float uTime;
  ${BILLBOARD}
  void main() {
    vUv = uv;
    vSeed = aShape.z;
    vGlow = aShape.w;
    vec3 base = aBase;
    float flicker = 1.0 + 0.12 * sin(uTime * (9.0 + 4.0 * aShape.z) + aShape.z * 40.0)
      + 0.06 * sin(uTime * 23.0 + aShape.z * 90.0);
    vec2 size = vec2(aShape.x, aShape.y * mix(flicker, 1.0 + 0.3 * (flicker - 1.0), vGlow));
    vec4 view = viewMatrix * vec4(base, 1.0);
    // Nearer to the camera and smaller by the same amount: it looks the same, but the box or the
    // logs it burns on do not cut through it.
    float nearer = 1.0 - min(0.6, size.x * mix(0.35, 0.5, vGlow) / max(length(view.xyz), 1e-3));
    view.xyz *= nearer;
    size *= nearer;
    float dist = -view.z;
    vFade = smoothstep(0.02, 0.12, dist);
    if (vGlow > 0.5) {
      size = limited(size, dist);
      view.xy += position.xy * size;
    } else {
      // Flames stand upright: they turn to the camera around the vertical axis only.
      vec3 upView = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
      // From above a flame would be a line, so it also leans a little towards the camera.
      vec3 up = normalize(mix(upView, vec3(0.0, 1.0, 0.0), 0.35));
      view.xyz += vec3(1.0, 0.0, 0.0) * position.x * size.x + up * (position.y + 0.5) * size.y;
    }
    gl_Position = projectionMatrix * view;
  }
`

const FLAME_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying float vSeed;
  varying float vGlow;
  varying float vFade;
  uniform float uTime;
  uniform sampler2D uNoise;
  void main() {
    if (vGlow > 0.5) {
      float r = length(vUv - 0.5) * 2.0;
      float glow = pow(max(0.0, 1.0 - r), 2.2) * 0.2 * vFade;
      gl_FragColor = vec4(vec3(1.0, 0.36, 0.08) * glow, 1.0);
    } else {
      float y = vUv.y;
      vec2 at = vec2(vUv.x * 0.45 + vSeed * 7.3, y * 0.5 - uTime * 0.55 - vSeed * 3.1);
      float n = texture2D(uNoise, at).r;
      float x = (vUv.x - 0.5) * 2.0 + (n - 0.5) * 1.1 * y;
      float width = 1.15 * pow(max(y, 0.0) + 0.03, 0.42) * pow(max(0.0, 1.0 - y), 0.75);
      float body = 1.0 - abs(x) / max(width, 0.001);
      float a = smoothstep(0.0, 0.45, body - (n - 0.35) * 0.5 * y) * smoothstep(0.0, 0.06, y);
      if (a < 0.01) discard;
      float core = clamp(body * 1.25 - y * 0.55, 0.0, 1.0);
      vec3 color = mix(vec3(0.8, 0.04, 0.0), vec3(1.0, 0.24, 0.01), smoothstep(0.05, 0.45, core));
      color = mix(color, vec3(1.0, 0.62, 0.12), smoothstep(0.45, 1.0, core));
      // Alpha hides part of what is behind it, so a flame also shows against a white wall.
      gl_FragColor = vec4(color * a * vFade, 1.0 - a * 0.88 * vFade);
    }
    // Not tone mapped: that would turn bright orange into white.
    #include <colorspace_fragment>
  }
`

const SMOKE_VERTEX = /* glsl */ `
  attribute vec4 aSource; // place; w = 1 for the haze that fills the room
  attribute vec4 aPuff; // width of the fire, smoke 0..1, seed, phase
  attribute vec2 aSpan; // time the fire started and stopped smoking
  varying vec2 vUv;
  varying float vAlpha;
  varying float vShade;
  varying float vWarm;
  uniform float uTime;
  uniform vec3 uRoom;
  uniform float uCeiling;
  uniform float uTable;
  ${BILLBOARD}
  const float LIFE = ${PUFF_LIFE_S.toFixed(1)};
  void main() {
    float seed = aPuff.z;
    vec3 at;
    float size;
    vWarm = 0.0;
    if (aSource.w > 0.5) {
      // Haze: slow puffs spread through the ceiling layer and the layer at table height.
      bool top = aSource.y > 0.5;
      float layer = top ? uCeiling : uTable;
      vAlpha = 0.34 * (1.0 - exp(-layer / 5000.0));
      if (vAlpha < 0.004) { gl_Position = NOWHERE; return; }
      float drift = uTime * 0.05 + seed * 6.2832;
      at = vec3(
        (aSource.x - 0.5) * uRoom.x * 0.94 + 0.12 * sin(drift),
        uRoom.z * (top ? mix(0.76, 0.96, aPuff.w) : mix(0.28, 0.7, aPuff.w)),
        (aSource.z - 0.5) * uRoom.y * 0.94 + 0.12 * cos(drift * 1.3)
      );
      size = min(1.5, 0.42 * max(uRoom.x, uRoom.y)) * mix(0.75, 1.15, seed);
      vShade = 0.42;
    } else {
      float cycle = uTime / LIFE + aPuff.w;
      float t = fract(cycle);
      float born = uTime - t * LIFE;
      if (born < aSpan.x || born > aSpan.y) { gl_Position = NOWHERE; return; }
      float smoke = aPuff.y;
      float width = aPuff.x;
      float ceilingY = max(0.2, uRoom.z - 0.06 - 0.1 * seed - aSource.y);
      // Rises fast at first; what reaches the ceiling spreads along it.
      float way = 2.9 * (1.0 - pow(1.0 - t, 1.6)) * mix(0.8, 1.1, seed);
      float up = min(way, ceilingY);
      float along = max(0.0, way - ceilingY);
      float turn = seed * 40.0 + floor(cycle) * 2.4;
      float side = width * 0.3 * fract(seed * 17.0) + 0.1 * up * fract(seed * 29.0) + along * 0.8;
      at = aSource.xyz + vec3(cos(turn) * side, up, sin(turn) * side);
      at.x += 0.035 * up * sin(uTime * 0.9 + up * 2.6 + seed);
      size = width * 0.55 + 0.03 + up * mix(0.16, 0.3, smoke) + along * 0.4;
      vAlpha = mix(0.1, 0.6, smoke) * smoothstep(0.0, 0.07, t) * (1.0 - smoothstep(0.55, 1.0, t));
      vShade = mix(0.62, 0.2, smoke);
      vWarm = 0.7 * (1.0 - smoothstep(0.0, 0.35 + width, up)) * step(0.05, width);
    }
    float angle = seed * 6.2832 + uTime * 0.12 * (seed - 0.5);
    float c = cos(angle);
    float s = sin(angle);
    vUv = mat2(c, s, -s, c) * position.xy + 0.5;
    vec4 view = viewMatrix * vec4(at, 1.0);
    float dist = -view.z;
    // A puff right in front of the camera would only hide the picture.
    vAlpha *= smoothstep(0.08, 0.6, dist);
    if (vAlpha < 0.004) { gl_Position = NOWHERE; return; }
    view.xy += position.xy * limited(vec2(size), dist);
    gl_Position = projectionMatrix * view;
  }
`

const SMOKE_FRAGMENT = /* glsl */ `
  varying vec2 vUv;
  varying float vAlpha;
  varying float vShade;
  varying float vWarm;
  uniform sampler2D uPuff;
  uniform float uLight;
  void main() {
    float a = texture2D(uPuff, vUv).r * vAlpha;
    if (a < 0.004) discard;
    vec3 color = vec3(vShade) * uLight + vec3(0.5, 0.2, 0.05) * vWarm;
    gl_FragColor = vec4(color, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/** Smooth noise that repeats, and the same noise faded to a round puff. */
function noiseTextures(): { noise: DataTexture; puff: DataTexture } {
  const n = 64
  const lattice = (cells: number, salt: number) => {
    const v = (x: number, y: number) => {
      const s = Math.sin(((x + cells) % cells) * 127.1 + ((y + cells) % cells) * 311.7 + salt)
      return s * 43758.5453 - Math.floor(s * 43758.5453)
    }
    return (px: number, py: number) => {
      const [fx, fy] = [(px / n) * cells, (py / n) * cells]
      const [ix, iy] = [Math.floor(fx), Math.floor(fy)]
      const [tx, ty] = [fx - ix, fy - iy].map((t) => t * t * (3 - 2 * t)) as [number, number]
      const a = v(ix, iy) + (v(ix + 1, iy) - v(ix, iy)) * tx
      const b = v(ix, iy + 1) + (v(ix + 1, iy + 1) - v(ix, iy + 1)) * tx
      return a + (b - a) * ty
    }
  }
  const layers = [lattice(4, 1), lattice(8, 2), lattice(16, 3)] as const
  const noiseData = new Uint8Array(n * n)
  const puffData = new Uint8Array(n * n)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const v = 0.55 * layers[0](x, y) + 0.3 * layers[1](x, y) + 0.15 * layers[2](x, y)
      noiseData[y * n + x] = Math.round(v * 255)
      const r = Math.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2) / (n / 2)
      const round = clamp(1 - r * r, 0, 1)
      puffData[y * n + x] = Math.round(clamp(round * round * (0.45 + 1.1 * v), 0, 1) * 255)
    }
  }
  const texture = (data: Uint8Array<ArrayBuffer>, repeat: boolean) => {
    const t = new DataTexture(data, n, n, RedFormat)
    t.magFilter = LinearFilter
    t.minFilter = LinearFilter
    if (repeat) t.wrapS = t.wrapT = RepeatWrapping
    t.needsUpdate = true
    return t
  }
  return { noise: texture(noiseData, true), puff: texture(puffData, false) }
}

function quads(count: number, attributes: Readonly<Record<string, number>>) {
  const plane = new PlaneGeometry(1, 1)
  const geometry = new InstancedBufferGeometry()
  geometry.setIndex(plane.getIndex())
  geometry.setAttribute('position', plane.getAttribute('position'))
  geometry.setAttribute('uv', plane.getAttribute('uv'))
  for (const [name, size] of Object.entries(attributes)) {
    geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(count * size), size))
  }
  geometry.instanceCount = 0
  return geometry
}

/** Something that burns or smokes now. */
interface Burning {
  readonly id: string
  readonly kind: FireKind
  readonly at: Vec3
  readonly widthM: number
  readonly level: number
  readonly smoke: number
  /** Size of a burning box or model: it has flames on its top and its sides. */
  readonly size: Vec3 | null
}

export class FireView {
  readonly root = new Group()
  #fire: ViewportFire | null = null
  #items = new Map<string, ItemVisual>()
  #level: GraphicsLevel
  #textures = noiseTextures()
  #time = { value: 0 }
  #light = { value: 1 }
  #room = { value: new Vector3() }
  #ceiling = { value: 0 }
  #table = { value: 0 }
  #maxNdc: { value: number }
  #flames: Mesh<InstancedBufferGeometry, ShaderMaterial>
  #smoke: Mesh<InstancedBufferGeometry, ShaderMaterial>
  /** When each thing started and stopped smoking, on the clock of the puffs. */
  #spans = new Map<string, { from: number; to: number; source: Burning }>()
  #lamp: PointLight | null = null
  #lampPower = 0
  #drag: { id: string; delta: Vector3 } | null = null
  #outline: LineSegments | null = null
  #ring: Mesh | null = null
  #ringKey = ''
  #drawnKey = ''

  constructor(level: GraphicsLevel = 'high') {
    this.#level = level
    this.#maxNdc = { value: MAX_PUFF_NDC[level] }
    this.root.name = 'cirku-fire-root'
    this.#flames = new Mesh(
      quads(FIRE_PUFFS.high.flames, { aBase: 3, aShape: 4 }),
      new ShaderMaterial({
        vertexShader: FLAME_VERTEX,
        fragmentShader: FLAME_FRAGMENT,
        uniforms: {
          uTime: this.#time,
          uNoise: { value: this.#textures.noise },
          uMaxNdc: this.#maxNdc,
        },
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        // Color is added; alpha says how much of the background stays.
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: SrcAlphaFactor,
        // The canvas itself stays opaque, or the page behind it shines through.
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
      }),
    )
    this.#smoke = new Mesh(
      quads(FIRE_PUFFS.high.smoke + FIRE_PUFFS.high.haze, { aSource: 4, aPuff: 4, aSpan: 2 }),
      new ShaderMaterial({
        vertexShader: SMOKE_VERTEX,
        fragmentShader: SMOKE_FRAGMENT,
        uniforms: {
          uTime: this.#time,
          uPuff: { value: this.#textures.puff },
          uMaxNdc: this.#maxNdc,
          uLight: this.#light,
          uRoom: this.#room,
          uCeiling: this.#ceiling,
          uTable: this.#table,
        },
        transparent: true,
        depthWrite: false,
      }),
    )
    this.#flames.renderOrder = 20
    this.#smoke.renderOrder = 21
    for (const mesh of [this.#flames, this.#smoke]) {
      mesh.frustumCulled = false
      mesh.raycast = noRaycast
      mesh.visible = false
      this.root.add(mesh)
    }
  }

  setGraphics(level: GraphicsLevel): void {
    if (level === this.#level) return
    this.#level = level
    this.#maxNdc.value = MAX_PUFF_NDC[level]
    this.#drawnKey = ''
    this.#syncLamp()
    this.#syncBurning()
  }

  /** How bright the room is, 0 to 1: smoke does not glow at night. */
  setDaylight(brightness: number): void {
    this.#light.value = clamp(brightness, 0.12, 1)
  }

  /** Shows an item `delta` away from its place while it is dragged. */
  setDrag(id: string | null, delta: Vector3 = new Vector3()): void {
    this.#drag = id ? { id, delta } : null
    this.#syncItems()
  }

  update(fire: ViewportFire | null): void {
    this.#fire = fire
    if (!fire?.state) {
      // Stop: everything is unburnt again and the smoke is gone at once.
      this.#spans.clear()
      this.#time.value = 0
    }
    this.#syncItems()
    this.#syncLamp()
    this.#syncBurning()
  }

  /** How burnt an imported model is; 0 when it does not burn. */
  modelChar(id: string): number {
    return charOf(this.#fire?.state?.items[id])
  }

  #positionOf(item: FireItem): Vec3 {
    const [x, y, z] = item.position
    const delta = this.#drag?.id === item.id ? this.#drag.delta : null
    return delta ? [x + delta.x, y + delta.y, z + delta.z] : [x, y, z]
  }

  #syncItems(): void {
    const items = this.#fire?.items ?? []
    const boxes = new Map(this.#fire?.boxes.map((b) => [b.id, b]))
    const seen = new Set<string>()
    for (const item of items) {
      const box = boxes.get(item.id)
      if (item.kind === 'box' && !box) continue
      seen.add(item.id)
      const key = JSON.stringify(
        item.kind === 'box'
          ? [item.kind, item.boxM, box!.burn?.material]
          : [item.kind, fireWidthM(item)],
      )
      let visual = this.#items.get(item.id)
      if (visual?.key !== key) {
        if (visual) this.#removeItem(item.id, visual)
        const made: Omit<ItemVisual, 'key'> =
          item.kind === 'box'
            ? createBox(box!)
            : {
                group:
                  item.kind === 'candle'
                    ? createCandle()
                    : item.kind === 'smoke'
                      ? createSmokeDish()
                      : createLogs(fireWidthM(item)),
              }
        made.group.name = `fire-item-${item.id}`
        made.group.traverse((o) => (o.userData.fireItemId = item.id))
        visual = { key, ...made }
        this.#items.set(item.id, visual)
        this.root.add(made.group)
      }
      visual.group.position.set(...this.#positionOf(item))
      if (visual.body) {
        visual.body.color.copy(visual.bodyColor!).lerp(CHARRED, this.modelChar(item.id))
      }
    }
    for (const [id, visual] of [...this.#items]) if (!seen.has(id)) this.#removeItem(id, visual)
    this.#syncSelection(items.find((i) => i.id === this.#fire?.selectedItemId))
  }

  #removeItem(id: string, visual: ItemVisual): void {
    this.root.remove(visual.group)
    disposeTree(visual.group)
    this.#items.delete(id)
  }

  /** The frame around the selected item, and how far its fire can spread. */
  #syncSelection(item: FireItem | undefined): void {
    const live = item && this.#fire?.state?.items[item.id]
    const reach =
      !item || item.kind === 'smoke' || (item.kind === 'box' && item.canBurn === false)
        ? 0
        : live?.burnt
          ? 0
          : spreadReachM(
              firePowerKw(item.kind, fireWidthM(item)) * (live?.burning ? live.level : 1),
            )
    const key = item ? JSON.stringify([item.id, item.kind, item.boxM, item.sizeM]) : ''
    const ringKey = item ? `${key}${reach.toFixed(2)}` : ''
    if (ringKey !== this.#ringKey) {
      this.#ringKey = ringKey
      for (const old of [this.#outline, this.#ring]) {
        if (!old) continue
        this.root.remove(old)
        disposeTree(old)
      }
      this.#outline = null
      this.#ring = null
      if (item) {
        const size: Vec3 =
          item.kind === 'box'
            ? (item.boxM ?? [0.3, 0.3, 0.3])
            : item.kind === 'candle'
              ? [0.06, CANDLE_HEIGHT_M + 0.03, 0.06]
              : [fireWidthM(item), fireWidthM(item) * 0.5, fireWidthM(item)]
        const [w, h, d] = size.map((v) => v + 0.016) as [number, number, number]
        const frame = new BoxGeometry(w, h, d)
        this.#outline = new LineSegments(
          new EdgesGeometry(frame),
          new LineBasicMaterial({ color: ACCENT }),
        )
        frame.dispose()
        this.#outline.userData.liftM = h / 2
        this.#outline.raycast = noRaycast
        this.root.add(this.#outline)
        if (reach > 0.02) {
          const ring = new RingGeometry(Math.max(0, reach - 0.008), reach, 96)
          ring.rotateX(-Math.PI / 2)
          this.#ring = new Mesh(
            ring,
            new MeshBasicMaterial({
              color: ACCENT,
              transparent: true,
              opacity: 0.35,
              depthWrite: false,
              side: DoubleSide,
            }),
          )
          this.#ring.raycast = noRaycast
          this.root.add(this.#ring)
        }
      }
    }
    if (!item) return
    const [x, y, z] = this.#positionOf(item)
    this.#outline?.position.set(x, y + (this.#outline.userData.liftM as number), z)
    this.#ring?.position.set(x, y + 0.002, z)
  }

  /** Selection marks: editor furniture, left out of what a camera sees. */
  furniture(): Object3D[] {
    return [this.#outline, this.#ring].filter((o) => o !== null)
  }

  #burning(): Burning[] {
    const fire = this.#fire
    const state = fire?.state
    if (!state) return []
    const list: Burning[] = []
    for (const item of fire.items) {
      const live = state.items[item.id]
      if (item.kind === 'box' || !live || live.level <= 0) continue
      const [x, y, z] = item.position
      const lift = item.kind === 'candle' ? CANDLE_HEIGHT_M : 0.015
      list.push({
        id: item.id,
        kind: item.kind,
        at: [x, y + lift, z],
        widthM: fireWidthM(item),
        level: live.level,
        smoke: live.smoke,
        size: null,
      })
    }
    for (const box of fire.boxes) {
      const live = state.items[box.id]
      if (!live || live.level <= 0) continue
      const size = boxSize(box)
      list.push({
        id: box.id,
        kind: 'box',
        at: [(box.min[0] + box.max[0]) / 2, box.min[1], (box.min[2] + box.max[2]) / 2],
        widthM: burningWidthM(size[0], size[2]),
        level: live.level,
        smoke: live.smoke,
        size,
      })
    }
    return list.sort((a, b) => (a.id < b.id ? -1 : 1))
  }

  /** Writes the puffs again, only when a fire changed; in between the graphics card moves them. */
  #syncBurning(): void {
    const state = this.#fire?.state
    this.#room.value.set(...(this.#fire?.roomM ?? DEFAULT_FIRE_ROOM_M))
    this.#ceiling.value = state?.ceilingPpm ?? 0
    this.#table.value = state?.tablePpm ?? 0
    const burning = this.#burning()

    const now = this.#time.value
    for (const source of burning) {
      const span = this.#spans.get(source.id)
      if (span && span.to === NEVER) span.source = source
      else this.#spans.set(source.id, { from: now, to: NEVER, source })
    }
    const lit = new Set(burning.map((b) => b.id))
    for (const [id, span] of this.#spans) {
      if (!lit.has(id) && span.to === NEVER) span.to = now
      if (now - span.to > PUFF_LIFE_S) this.#spans.delete(id)
    }

    const key = JSON.stringify([this.#level, [...this.#spans.values()]])
    if (key !== this.#drawnKey) {
      this.#drawnKey = key
      this.#writeFlames(burning)
      this.#writeSmoke()
    }
    this.#flames.visible = burning.some((b) => b.kind !== 'smoke')
    this.#smoke.visible = this.#spans.size > 0 || this.#ceiling.value > 5 || this.#table.value > 5

    let biggest: Burning | null = null
    let power = 0
    for (const b of burning) {
      if (b.kind === 'smoke') continue
      const kw = firePowerKw(b.kind, b.widthM) * b.level
      if (kw > power) [biggest, power] = [b, kw]
    }
    this.#lampPower = power
    if (this.#lamp && biggest) {
      const lift = biggest.size ? biggest.size[1] : 0
      const height = flameHeightM(biggest.kind, power, biggest.widthM)
      this.#lamp.position.set(
        biggest.at[0],
        biggest.at[1] + lift + 0.05 + height * 0.5,
        biggest.at[2],
      )
    }
    this.#applyLamp()
  }

  /**
   * One light without shadows for the biggest fire. It is made together with the first fire of the
   * project, not when that fire is lit: another light means every material is prepared again.
   */
  #syncLamp(): void {
    const wanted =
      this.#level !== 'low' && ((this.#fire?.items.length ?? 0) > 0 || this.#lamp !== null)
    if (wanted && !this.#lamp) {
      this.#lamp = new PointLight('#ff8a3c', 0, 6, 2)
      this.root.add(this.#lamp)
    } else if (!wanted && this.#lamp) {
      this.root.remove(this.#lamp)
      this.#lamp.dispose()
      this.#lamp = null
    }
  }

  #applyLamp(): void {
    if (!this.#lamp) return
    const t = this.#time.value
    const flicker = 1 + 0.1 * Math.sin(t * 11) + 0.07 * Math.sin(t * 17.3 + 1)
    this.#lamp.intensity =
      this.#lampPower > 0 ? Math.min(7, 0.85 * Math.sqrt(this.#lampPower)) * flicker : 0
  }

  #writeFlames(burning: readonly Burning[]): void {
    const fires = burning.filter((b) => b.kind !== 'smoke')
    const geometry = this.#flames.geometry
    const base = geometry.getAttribute('aBase') as BufferAttribute
    const shape = geometry.getAttribute('aShape') as BufferAttribute
    const each = Math.min(
      MAX_FLAMES_PER_FIRE,
      Math.floor(FIRE_PUFFS[this.#level].flames / Math.max(1, fires.length)),
    )
    let n = 0
    const add = (x: number, y: number, z: number, w: number, h: number, seed: number, glow = 0) => {
      base.setXYZ(n, x, y, z)
      shape.setXYZW(n, w, h, seed, glow)
      n++
    }
    for (const fire of fires) {
      const [x, y, z] = fire.at
      const kw = firePowerKw(fire.kind, fire.widthM) * fire.level
      const height = flameHeightM(fire.kind, kw, fire.widthM)
      const lift = fire.size?.[1] ?? 0
      // Around a candle the glow is small, around a big fire it fills the corner of the room.
      const glow = fire.kind === 'candle' ? 0.22 : 1.2 * fire.widthM + 1.3 * height
      add(x, y + lift + height * 0.4, z, glow, glow, 0, 1)
      if (fire.kind === 'candle') {
        add(x, y - 0.002, z, 0.016, height * 1.15, 0.31)
        continue
      }
      const seedOf = (i: number) => spread(i + 1, 0.618034)
      for (let i = 0; i < each - 1; i++) {
        const seed = seedOf(i)
        if (fire.size && i % 2 === 1) {
          // On the sides, just outside the wall.
          const [w, h, d] = fire.size
          const side = ((i - 1) / 2) % 4
          const along = spread(i, 0.754878) * 0.8 - 0.4
          const out = 0.012
          const [dx, dz] =
            side === 0
              ? [along * w, d / 2 + out]
              : side === 1
                ? [w / 2 + out, along * d]
                : side === 2
                  ? [along * w, -d / 2 - out]
                  : [-w / 2 - out, along * d]
          const tall = Math.max(0.05, h * 0.65) * (0.6 + 0.5 * seed) * fire.level
          add(x + dx, y + h * 0.45 * seed, z + dz, Math.min(w, d) * 0.5, tall, seed)
          continue
        }
        // Tall in the middle, low at the edge.
        const r = Math.sqrt((i + 0.4) / each)
        const angle = i * 2.399963
        const [rx, rz] = fire.size
          ? [fire.size[0] * 0.45, fire.size[2] * 0.45]
          : [fire.widthM * 0.42, fire.widthM * 0.42]
        const tall = height * (1.25 - 0.75 * r) * (0.75 + 0.45 * seed)
        const wide = (fire.widthM * 0.62 + height * 0.12) * (1 - 0.3 * r)
        add(x + Math.cos(angle) * r * rx, y + lift, z + Math.sin(angle) * r * rz, wide, tall, seed)
      }
    }
    base.needsUpdate = true
    shape.needsUpdate = true
    geometry.instanceCount = n
  }

  #writeSmoke(): void {
    const { smoke, haze } = FIRE_PUFFS[this.#level]
    const geometry = this.#smoke.geometry
    const sourceAt = geometry.getAttribute('aSource') as BufferAttribute
    const puff = geometry.getAttribute('aPuff') as BufferAttribute
    const spanAt = geometry.getAttribute('aSpan') as BufferAttribute
    let n = 0
    for (let i = 0; i < haze; i++) {
      const top = i % 3 !== 2
      sourceAt.setXYZW(n, spread(i + 1, 0.754878), top ? 1 : 0, spread(i + 1, 0.569841), 1)
      puff.setXYZW(n, 0, 0, spread(i + 1, 0.618034), spread(i + 1, 0.381966))
      spanAt.setXY(n, 0, NEVER)
      n++
    }
    const spans = [...this.#spans.values()]
    const each = Math.min(
      this.#level === 'high' ? MAX_SMOKE_PER_FIRE : smoke / 3,
      Math.floor(smoke / Math.max(1, spans.length)),
    )
    for (const { from, to, source } of spans) {
      const candle = source.kind === 'candle'
      // A candle hardly smokes: a few thin puffs, and the rest is for the others.
      const count = Math.floor(candle ? Math.min(6, each) : each)
      const amount = candle ? 0 : source.smoke
      const y = source.at[1] + (source.size ? source.size[1] : 0)
      const height = flameHeightM(
        source.kind,
        firePowerKw(source.kind, source.widthM),
        source.widthM,
      )
      for (let i = 0; i < count; i++) {
        sourceAt.setXYZW(n, source.at[0], y + height * 0.55, source.at[2], 0)
        puff.setXYZW(n, candle ? 0.004 : source.widthM, amount, spread(i + 1, 0.618034), i / count)
        spanAt.setXY(n, from, to)
        n++
      }
    }
    for (const a of [sourceAt, puff, spanAt]) a.needsUpdate = true
    geometry.instanceCount = n
  }

  /** Every frame: only the clock moves on. */
  tick(dtS: number): void {
    const fire = this.#fire
    if (!fire?.state || fire.paused) return
    if (!this.#flames.visible && !this.#smoke.visible) return
    this.#time.value += dtS
    this.#applyLamp()
  }

  /** Things a click can hit. */
  targets(): Object3D[] {
    return [...this.#items.values()].map((v) => v.group)
  }

  dispose(): void {
    disposeTree(this.root)
    this.#lamp?.dispose()
    this.root.clear()
    this.#items.clear()
    this.#spans.clear()
    this.#textures.noise.dispose()
    this.#textures.puff.dispose()
  }
}
