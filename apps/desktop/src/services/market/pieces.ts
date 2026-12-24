import {
  createEmptyProject,
  type Environment,
  type PartInstance,
  type ProjectDocument,
} from '@cirku/project-format'
import type { ProjectContent } from '@cirku/project-api'
import { generateDuplicatePartName } from '@/services/partPlacement'
import { isPiPartId } from '@/services/piFiles'

/** Taking pieces out of a project to share them, and putting them into another one (Phase 11). */

export type MarketKind = 'setup' | 'circuit' | 'code' | 'world' | 'part'
export interface PieceChoice {
  circuit: boolean
  code: boolean
  world: boolean
  dashboard: boolean
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function without<T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> {
  const copy = { ...value }
  delete copy[key]
  return copy
}

/** Files that belong to a board that is still placed, not leftovers of removed ones. */
function boardFiles(doc: ProjectDocument) {
  const main = new Set(
    doc.devices
      .filter((d) => doc.parts.some((p) => p.id === d.partInstanceId))
      .map((d) => d.mainFile),
  )
  return doc.files.filter(
    (f) => main.has(f.path) || doc.parts.some((p) => f.path.startsWith(`${p.id}/`)),
  )
}

export const ownerOf = (doc: ProjectDocument, path: string): PartInstance | undefined =>
  doc.parts.find((p) => path.startsWith(`${p.id}/`)) ??
  doc.parts.find((p) => doc.devices.some((d) => d.partInstanceId === p.id && d.mainFile === path))

/** What the room holds, in words. Empty for a plain room. */
export function worldTexts(doc: ProjectDocument): string[] {
  const env = doc.environment
  const count = (n: number | undefined, one: string, many?: string) =>
    n ? [plural(n, one, many)] : []
  const people = env.people ?? []
  const moving = (kind: string) =>
    people.filter((p) => (p.kind ?? 'person') === kind).length || undefined
  const water = env.water?.items ?? []
  const base = createEmptyProject({ id: 'x', now: '' }).environment
  const plain = (Object.keys(base) as (keyof Environment)[]).every((k) => env[k] === base[k])
  return [
    ...count(doc.scene.models?.length, '3D model'),
    ...count(moving('person'), 'walking person', 'walking people'),
    ...count(moving('car'), 'moving car'),
    ...count((moving('ball') ?? 0) + (moving('model') ?? 0), 'moving object'),
    ...count(water.filter((i) => i.kind === 'tank').length, 'water tank'),
    ...count(water.filter((i) => i.kind === 'pot').length, 'plant pot'),
    ...count(water.filter((i) => i.kind === 'tap').length, 'tap'),
    ...count(env.fire?.items?.length, 'fire or smoke item'),
    ...count(env.zones?.length, 'zone'),
    ...(env.water?.rain && env.water.rain !== 'off' ? ['rain'] : []),
    ...(env.dayNight?.enabled ? ['day and night'] : []),
    ...(plain ? [] : ['light and weather']),
  ]
}

export function availablePieces(doc: ProjectDocument) {
  return {
    circuit: doc.parts.length > 0,
    code: boardFiles(doc).length > 0,
    world: worldTexts(doc).length > 0,
    dashboard: (doc.dashboard?.widgets.length ?? 0) > 0,
  }
}

export function kindOf(choice: PieceChoice): Exclude<MarketKind, 'part'> | null {
  if (choice.world && (choice.circuit || choice.code)) return 'setup'
  if (choice.circuit) return 'circuit'
  if (choice.world) return 'world'
  return choice.code ? 'code' : null
}

/** A copy with only the chosen pieces, and without anything private to this computer. */
export function takePieces(
  doc: ProjectDocument,
  choice: PieceChoice,
  options: { id: string; now: string },
): ProjectDocument {
  const empty = createEmptyProject({ ...options, name: doc.name })
  const files = choice.code ? boardFiles(doc) : []
  // Code on its own keeps its boards, so that it opens and runs somewhere.
  const parts: PartInstance[] = choice.circuit
    ? doc.parts
    : doc.parts
        .filter((p) => files.some((f) => ownerOf(doc, f.path)?.id === p.id))
        .map((p) => without(p, 'mount'))
  const ids = new Set(parts.map((p) => p.id))
  const curves = (doc.sensorCurves ?? []).filter((c) => choice.circuit && ids.has(c.partInstanceId))
  const out: ProjectDocument = {
    ...empty,
    parts,
    devices: choice.code ? doc.devices.filter((d) => ids.has(d.partInstanceId)) : [],
    wires: choice.circuit ? doc.wires : [],
    files,
    scene: { ...empty.scene, camera: doc.scene.camera, gridSnapM: doc.scene.gridSnapM },
  }
  if (curves.length) out.sensorCurves = curves
  if (doc.customParts) out.customParts = doc.customParts
  if (choice.dashboard && doc.dashboard) out.dashboard = doc.dashboard
  if (choice.world) {
    out.environment = doc.environment
    if (doc.scene.models?.length) {
      // `sourcePath` is a folder on the maker's computer.
      out.scene.models = doc.scene.models.map((m) => without(m, 'sourcePath'))
    }
    const hoses = doc.environment.water?.hoses
    if (hoses) {
      out.environment = {
        ...doc.environment,
        water: {
          ...doc.environment.water,
          hoses: hoses.filter((h) =>
            [h.from, h.to].every((end) => end.kind !== 'part' || ids.has(end.id)),
          ),
        },
      }
    }
  }
  return structuredClone(out)
}

export function piecesText(doc: ProjectDocument) {
  return {
    circuit: `${plural(doc.parts.length, 'part')} and ${plural(doc.wires.length, 'wire')}`,
    code: plural(doc.files.length, 'file'),
    world: worldTexts(doc).join(', '),
  }
}

const EPS = 1_000_000
const round = (n: number) => Math.round(n * EPS) / EPS
/** Free space between what is there and what is added: two breadboards fit side by side. */
const GAP_M = 0.25

function besideOffset(target: ProjectDocument, parts: readonly PartInstance[]): number {
  if (target.parts.length === 0 || parts.length === 0) return 0
  const right = Math.max(...target.parts.map((p) => p.transform.position[0]))
  const left = Math.min(...parts.map((p) => p.transform.position[0]))
  return round(right - left + GAP_M)
}

/** Copies parts with everything that hangs on them, under new ids, beside what is there. */
function copyParts(
  target: ProjectDocument,
  item: ProjectDocument,
  parts: readonly PartInstance[],
  newId: () => string,
): ProjectContent {
  const ids = new Map(parts.map((p) => [p.id, newId()]))
  const dx = besideOffset(target, parts)
  const names: { name: string }[] = [...target.parts]
  const nextName = (name: string) => {
    const free = !names.some((n) => n.name.trim().toLowerCase() === name.trim().toLowerCase())
    const chosen = free ? name : generateDuplicatePartName(name, names)
    names.push({ name: chosen })
    return chosen
  }
  const files = item.files.flatMap((f) => {
    const owner = ownerOf(item, f.path)
    const id = owner && ids.get(owner.id)
    if (!owner || !id) return []
    const inside = f.path.startsWith(`${owner.id}/`)
      ? f.path.slice(owner.id.length + 1)
      : f.path.split('/').pop()!
    return [{ from: f.path, path: `${id}/${inside}`, content: f.content }]
  })
  return {
    parts: parts.map((p) => {
      const { mount, ...part } = structuredClone(p)
      const [x, y, z] = part.transform.position
      const hostId = mount && ids.get(mount.hostId)
      return {
        ...part,
        id: ids.get(p.id)!,
        name: nextName(part.name),
        transform: { ...part.transform, position: [round(x + dx), y, z] },
        ...(mount && hostId ? { mount: { ...mount, hostId } } : {}),
      }
    }),
    devices: item.devices.flatMap((d) => {
      const partInstanceId = ids.get(d.partInstanceId)
      const mainFile = files.find((f) => f.from === d.mainFile)?.path
      return partInstanceId && mainFile ? [{ ...d, id: newId(), partInstanceId, mainFile }] : []
    }),
    wires: item.wires.flatMap((w) => {
      const from = ids.get(w.from.partInstanceId)
      const to = ids.get(w.to.partInstanceId)
      if (!from || !to) return []
      return [
        {
          ...structuredClone(w),
          id: newId(),
          from: { ...w.from, partInstanceId: from },
          to: { ...w.to, partInstanceId: to },
          bends: w.bends.map(([bx, by]): [number, number] => [bx + dx * 1000, by]),
          ...(w.bends3d && {
            bends3d: w.bends3d.map(([bx, by, bz]): [number, number, number] => [bx + dx, by, bz]),
          }),
        },
      ]
    }),
    sensorCurves: (item.sensorCurves ?? []).flatMap((c) => {
      const partInstanceId = ids.get(c.partInstanceId)
      return partInstanceId ? [{ ...structuredClone(c), partInstanceId }] : []
    }),
    files: files.map(({ path, content }) => ({ path, content })),
  }
}

export function circuitContent(
  target: ProjectDocument,
  item: ProjectDocument,
  newId: () => string = () => crypto.randomUUID(),
): ProjectContent {
  const bottom = Math.max(0, ...(target.dashboard?.widgets ?? []).map((w) => w.y + w.h))
  return {
    ...copyParts(target, item, item.parts, newId),
    widgets: (item.dashboard?.widgets ?? []).map((w) => ({ ...w, id: newId(), y: w.y + bottom })),
  }
}

/** Objects of the room. The open project keeps its own light, weather, rain and day length. */
export function worldContent(
  item: ProjectDocument,
  newId: () => string = () => crypto.randomUUID(),
): ProjectContent {
  const env = structuredClone(item.environment)
  const models = structuredClone(item.scene.models ?? [])
  const water = env.water?.items ?? []
  const ids = new Map([...models, ...water].map((e) => [e.id, newId()]))
  return {
    models: models.map((m) => ({ ...m, id: ids.get(m.id)! })),
    zones: (env.zones ?? []).map((z) => ({ ...z, id: newId() })),
    people: (env.people ?? []).map(({ modelId, ...p }) => ({
      ...p,
      id: newId(),
      ...(modelId && ids.has(modelId) ? { modelId: ids.get(modelId)! } : {}),
    })),
    waterItems: water.map((i) => ({ ...i, id: ids.get(i.id)! })),
    hoses: (env.water?.hoses ?? []).flatMap((h) => {
      const end = (e: typeof h.from) => {
        if (e.kind === 'floor') return e
        const id = e.kind === 'item' ? ids.get(e.id) : undefined
        return id ? { kind: 'item' as const, id } : null
      }
      const from = end(h.from)
      const to = end(h.to)
      return from && to ? [{ id: newId(), from, to }] : []
    }),
    fireItems: (env.fire?.items ?? []).map((i) => ({ ...i, id: newId() })),
  }
}

export interface CodeSource {
  board: PartInstance
  files: { name: string; content: string }[]
  /** Python files go beside the ones on a Pi; an Arduino board has one sketch. */
  python: boolean
}

export function codeSources(item: ProjectDocument): CodeSource[] {
  return item.parts.flatMap((board) => {
    const files = item.files
      .filter((f) => ownerOf(item, f.path)?.id === board.id)
      .map((f) => ({
        name: f.path.startsWith(`${board.id}/`)
          ? f.path.slice(board.id.length + 1)
          : f.path.split('/').pop()!,
        content: f.content,
      }))
    return files.length ? [{ board, files, python: isPiPartId(board.partId) }] : []
  })
}

/** `main.py` becomes `main-2.py` when the board already has one. */
function freeName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name
  const dot = name.lastIndexOf('.')
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  let n = 2
  while (taken.has(`${stem}-${n}${ext}`)) n++
  return `${stem}-${n}${ext}`
}

/**
 * Code goes to a board that is there (`to` maps a board of the item to one of the project) or, by
 * default, comes with a new board. Only an Arduino sketch replaces something, and undo brings it back.
 */
export function codeContent(
  target: ProjectDocument,
  item: ProjectDocument,
  to: Readonly<Record<string, string>>,
  sketchPath: (boardId: string) => string,
  newId: () => string = () => crypto.randomUUID(),
): ProjectContent {
  const sources = codeSources(item)
  const onNew = sources.filter((s) => !to[s.board.id]).map((s) => s.board)
  const content = copyParts(target, item, onNew, newId)
  const files = content.files ?? []
  for (const { board, files: own, python } of sources) {
    const targetId = to[board.id]
    if (!targetId) continue
    if (!python) {
      const main = item.devices.find((d) => d.partInstanceId === board.id)?.mainFile
      const sketch = own.find((f) => main?.endsWith(f.name)) ?? own[0]!
      files.push({ path: sketchPath(targetId), content: sketch.content })
      continue
    }
    const taken = new Set(
      [...target.files, ...files]
        .filter((f) => f.path.startsWith(`${targetId}/`))
        .map((f) => f.path.slice(targetId.length + 1)),
    )
    for (const f of own) {
      const name = freeName(f.name, taken)
      taken.add(name)
      files.push({ path: `${targetId}/${name}`, content: f.content })
    }
  }
  return { ...content, files }
}
