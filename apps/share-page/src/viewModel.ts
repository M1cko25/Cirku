/**
 * Pure document -> view model for the read-only viewer (steps 8.14-8.16, tested in
 * viewModel.test.ts). No Vue, no DOM, no fetch: the page feeds it the shared project document and
 * a catalog lookup, and gets back the parts list, wires list and code per board.
 */
import {
  fireBoxes,
  parseProject,
  resolveMovingObject,
  type ProjectDocument,
  type ResolvedMovingObject,
} from '@cirku/project-format'
import type { PartManifest } from '@cirku/parts'
import type { SceneModel } from '@cirku/project-format'
import type { SceneCameraPose, ViewportFire, ViewportWater } from '@cirku/scene'

/** What the viewer needs to know about a part type (built from `@cirku/parts` by the page). */
export interface CatalogEntry {
  manifest: PartManifest
  modelUrl?: string
  thumbnailUrl?: string
  datasheet?: string | null
}

export type CatalogLookup = (partId: string) => CatalogEntry | undefined

export interface ViewerPin {
  id: string
  label: string
  type: string
  /** "LED anode", "Uno D13" ... one entry per wire on this pin. */
  connectedTo: string[]
}

export interface ViewerPart {
  id: string
  partId: string
  name: string
  /** Human type, e.g. "Uno R3 compatible"; "Custom part" when it is not in the library. */
  typeName: string
  category: string
  /** Built-in model URL; absent for custom parts, which are drawn as a labelled box. */
  modelUrl?: string
  thumbnailUrl?: string
  custom: boolean
  datasheet: string | null
  /** LED colour name for lens tinting, when the part has one. */
  ledColor?: string
  /** All pins of the part (wired ones for breadboards, which have hundreds of holes). */
  pins: ViewerPin[]
  position: [number, number, number]
  rotation: [number, number, number, number]
  scale: number
}

export interface ViewerWire {
  id: string
  from: ViewerWireEnd
  to: ViewerWireEnd
  color: string
  colorName: string
  /** "Uno D13 → LED anode (red wire)". */
  label: string
  style: 'curved' | 'straight' | 'bent'
  bends3d: [number, number, number][]
  endA?: 'male' | 'female'
  endB?: 'male' | 'female'
  bendCorner?: 'auto' | 'x' | 'z'
}

export interface ViewerWireEnd {
  partInstanceId: string
  pinId: string
  partName: string
  pinLabel: string
  /** "Uno D13". */
  text: string
}

export interface ViewerCodeFile {
  path: string
  /** File name without folders. */
  name: string
  content: string
}

export interface ViewerBoard {
  deviceId: string
  partInstanceId: string
  name: string
  language: 'arduino' | 'micropython' | 'python'
  languageLabel: string
  mainFile: string
  files: ViewerCodeFile[]
}

export interface ViewerModel {
  id: string
  name: string
  glbBase64: string
  position: [number, number, number]
  rotation: [number, number, number, number]
  scale: number
  visible: boolean
  locked: boolean
  role: 'room' | 'obstacle' | 'prop'
}

export interface ViewerMover {
  id: string
  name: string
  kind: ResolvedMovingObject['kind']
  shape: ResolvedMovingObject['shape']
  modelId?: string
  position: [number, number, number]
  yawRad: number
  visible: boolean
}

export interface ViewerProject {
  parts: ViewerPart[]
  wires: ViewerWire[]
  boards: ViewerBoard[]
  /** Uploaded scene models (rooms, props); `glbBase64` may still be a `cirku-asset:` ref. */
  models: ViewerModel[]
  /** Moving objects. Their own 3D files are in `models` too (see `movingModelIds`). */
  movers: ViewerMover[]
  /** Tanks, plant pots, taps and hoses as they are at the start of a run. */
  water: ViewportWater | null
  /** Candles, fires, smoke sources and burnable boxes, not lit. */
  fire: ViewportFire | null
  /** Names of parts drawn as a labelled box because they have no built-in 3D model. */
  boxParts: string[]
}

const COLOR_NAMES: readonly [string, string][] = [
  ['red', '#ef4444'],
  ['orange', '#f97316'],
  ['yellow', '#eab308'],
  ['green', '#22c55e'],
  ['blue', '#3b82f6'],
  ['purple', '#a855f7'],
  ['pink', '#ec4899'],
  ['brown', '#92400e'],
  ['black', '#111111'],
  ['white', '#f5f5f5'],
  ['grey', '#9ca3af'],
]

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Nearest everyday colour name for a wire colour such as `#d62828`. */
export function colorName(hex: string): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) return 'coloured'
  const [r, g, b] = hexToRgb(hex)
  let best = 'coloured'
  let bestDist = Infinity
  for (const [name, ref] of COLOR_NAMES) {
    const [rr, rg, rb] = hexToRgb(ref)
    const d = (r - rr) ** 2 + (g - rg) ** 2 + (b - rb) ** 2
    if (d < bestDist) {
      bestDist = d
      best = name
    }
  }
  return best
}

const LANGUAGE_LABELS = {
  arduino: 'Arduino C++',
  micropython: 'MicroPython',
  python: 'Python',
} as const

export function languageLabel(language: keyof typeof LANGUAGE_LABELS): string {
  return LANGUAGE_LABELS[language]
}

/** Folder part of a project path ("uno-1/main.ino" -> "uno-1"), '' for a top-level file. */
function dirOf(path: string): string {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i)
}

function nameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** The main file first, then the other files in the same folder (sorted by name). */
export function boardFiles(
  doc: Pick<ProjectDocument, 'files'>,
  mainFile: string,
): ViewerCodeFile[] {
  const dir = dirOf(mainFile)
  const files: ViewerCodeFile[] = []
  const main = doc.files.find((f) => f.path === mainFile)
  if (main) files.push({ path: main.path, name: nameOf(main.path), content: main.content })
  if (dir) {
    const others = doc.files
      .filter((f) => f.path !== mainFile && dirOf(f.path) === dir)
      .sort((a, b) => a.path.localeCompare(b.path))
    for (const f of others) files.push({ path: f.path, name: nameOf(f.path), content: f.content })
  }
  return files
}

/** The project's `cirku-asset:` refs that need a signed link (scene models). */
export function assetRefs(doc: Pick<ProjectDocument, 'scene'>): string[] {
  const refs = new Set<string>()
  for (const m of doc.scene.models ?? []) {
    if (m.glbBase64.startsWith('cirku-asset:')) refs.add(m.glbBase64)
  }
  return [...refs]
}

/** Absolute URL for a signed path from the share function (`/storage/v1/...`). */
export function signedUrl(supabaseUrl: string, relativePath: string): string {
  return `${supabaseUrl.replace(/\/$/, '')}${relativePath.startsWith('/') ? '' : '/'}${relativePath}`
}

function sceneModel(m: SceneModel): ViewerModel {
  return {
    id: m.id,
    name: m.name,
    glbBase64: m.glbBase64,
    position: m.transform.position,
    rotation: m.transform.rotation,
    scale: m.transform.scale,
    visible: m.visible,
    locked: m.locked,
    role: m.role,
  }
}

/** People, cars, balls and own 3D files that move: how they look and where their path starts. */
function viewerMovers(doc: ProjectDocument): ViewerMover[] {
  const models = doc.scene.models ?? []
  return (doc.environment.people ?? []).map((p) => {
    const start = p.waypoints[0] ?? [0, 0, 1]
    const next = p.waypoints[1] ?? start
    const { kind, shape } = resolveMovingObject(p, models)
    return {
      id: p.id,
      name: p.name,
      kind,
      shape,
      modelId: p.modelId,
      position: [...start],
      yawRad: Math.atan2(next[0] - start[0], next[2] - start[2]),
      visible: p.visible,
    }
  })
}

function viewerWater(doc: ProjectDocument): ViewportWater | null {
  const water = doc.environment.water
  if (!water?.items?.length) return null
  return {
    items: water.items,
    hoses: water.hoses ?? [],
    // Rain would hang still in the air until Run is pressed (SceneView turns it on then).
    rain: 'off',
    state: null,
    paused: true,
    selectedItemId: null,
    selectedHoseId: null,
    drawing: null,
  }
}

function viewerFire(doc: ProjectDocument): ViewportFire | null {
  const items = doc.environment.fire?.items
  if (!items?.length) return null
  return { items, boxes: fireBoxes(doc), state: null, paused: true, selectedItemId: null }
}

export function buildViewerProject(doc: ProjectDocument, catalog: CatalogLookup): ViewerProject {
  const byId = new Map(doc.parts.map((p) => [p.id, p]))

  const pinLabel = (partInstanceId: string, pinId: string): string => {
    const inst = byId.get(partInstanceId)
    if (!inst) return pinId
    const custom = inst.pinLabels[pinId]
    if (custom) return custom
    const pin = catalog(inst.partId)?.manifest.pins.find((p) => p.id === pinId)
    return pin?.label ?? pinId
  }

  const end = (ref: { partInstanceId: string; pinId: string }): ViewerWireEnd => {
    const partName = byId.get(ref.partInstanceId)?.name ?? 'Unknown part'
    const label = pinLabel(ref.partInstanceId, ref.pinId)
    return {
      partInstanceId: ref.partInstanceId,
      pinId: ref.pinId,
      partName,
      pinLabel: label,
      text: `${partName} ${label}`,
    }
  }

  const wires: ViewerWire[] = doc.wires.map((w) => {
    const from = end(w.from)
    const to = end(w.to)
    const name = colorName(w.color)
    return {
      id: w.id,
      from,
      to,
      color: w.color,
      colorName: name,
      label: `${from.text} → ${to.text} (${name} wire)`,
      style: w.style ?? 'curved',
      bends3d: w.bends3d ?? [],
      endA: w.endA,
      endB: w.endB,
      bendCorner: w.bendCorner,
    }
  })

  const connections = new Map<string, string[]>()
  const addConn = (own: ViewerWireEnd, other: ViewerWireEnd) => {
    const key = `${own.partInstanceId}\u0000${own.pinId}`
    const list = connections.get(key) ?? []
    list.push(other.text)
    connections.set(key, list)
  }
  for (const w of wires) {
    addConn(w.from, w.to)
    addConn(w.to, w.from)
  }

  const boxParts: string[] = []
  const parts: ViewerPart[] = doc.parts.map((inst) => {
    const entry = catalog(inst.partId)
    const manifest = entry?.manifest
    const isBreadboard = manifest?.connectivity?.kind === 'breadboard'
    const connected = (pinId: string) => connections.get(`${inst.id}\u0000${pinId}`) ?? []
    let pins: ViewerPin[]
    if (isBreadboard || !manifest) {
      // Breadboards have hundreds of holes, and unknown (custom) parts have no pin list here:
      // list only the pins that carry a wire.
      const wired = new Set<string>()
      for (const w of doc.wires) {
        if (w.from.partInstanceId === inst.id) wired.add(w.from.pinId)
        if (w.to.partInstanceId === inst.id) wired.add(w.to.pinId)
      }
      pins = [...wired].map((id) => ({
        id,
        label: inst.pinLabels[id] ?? id,
        type: 'pin',
        connectedTo: connected(id),
      }))
    } else {
      pins = manifest.pins.map((p) => ({
        id: p.id,
        label: inst.pinLabels[p.id] ?? p.label,
        type: p.type,
        connectedTo: connected(p.id),
      }))
    }
    const custom = !manifest
    const modelUrl = entry?.modelUrl
    if (!modelUrl) boxParts.push(inst.name)
    const color = Object.hasOwn(inst.properties, 'color')
      ? inst.properties.color
      : manifest?.properties?.color
    return {
      id: inst.id,
      partId: inst.partId,
      name: inst.name,
      typeName: manifest?.name ?? 'Custom part',
      category: manifest?.category ?? 'custom',
      modelUrl,
      thumbnailUrl: entry?.thumbnailUrl,
      custom,
      datasheet:
        typeof entry?.datasheet === 'string' && /^https?:\/\//.test(entry.datasheet)
          ? entry.datasheet
          : null,
      ledColor: typeof color === 'string' ? color : undefined,
      pins,
      position: inst.transform.position,
      rotation: inst.transform.rotation,
      scale: inst.transform.scale,
    }
  })

  const boards: ViewerBoard[] = doc.devices.map((d) => ({
    deviceId: d.id,
    partInstanceId: d.partInstanceId,
    name: byId.get(d.partInstanceId)?.name ?? d.id,
    language: d.language,
    languageLabel: LANGUAGE_LABELS[d.language],
    mainFile: d.mainFile,
    files: boardFiles(doc, d.mainFile),
  }))

  return {
    parts,
    wires,
    boards,
    models: (doc.scene.models ?? []).map(sceneModel),
    movers: viewerMovers(doc),
    water: viewerWater(doc),
    fire: viewerFire(doc),
    boxParts,
  }
}

/**
 * A copy of the shared camera that the 3D view may change. Not `structuredClone`: the page hands
 * over a Vue proxy, which it refuses to copy, and then the 3D view never starts.
 */
export function copyCamera(camera: SceneCameraPose): SceneCameraPose {
  return { ...camera, position: [...camera.position], target: [...camera.target] }
}

/** Wires touching a part, for "what is this wired to" and wire highlighting. */
export function wiresOfPart(wires: readonly ViewerWire[], partInstanceId: string): ViewerWire[] {
  return wires.filter(
    (w) => w.from.partInstanceId === partInstanceId || w.to.partInstanceId === partInstanceId,
  )
}

/** Validate (and migrate) the shared document. Returns null when it is not a usable project. */
export function parseSharedDocument(document: unknown): ProjectDocument | null {
  const result = parseProject(JSON.stringify(document))
  return result.ok ? result.project : null
}
