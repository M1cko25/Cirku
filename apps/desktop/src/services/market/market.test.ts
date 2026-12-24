import { describe, expect, it } from 'vitest'
import { createProjectApi } from '@cirku/project-api'
import { createEmptyProject, parseProject, serializeProject } from '@cirku/project-format'
import type { ProjectDocument } from '@cirku/project-format'
import { projectTemplates } from '@/services/templates'
import { isOlder, marketError, searchQuery } from './api'
import {
  availablePieces,
  circuitContent,
  codeContent,
  codeSources,
  kindOf,
  takePieces,
  worldContent,
  worldTexts,
} from './pieces'
import { blankSecrets, findSecrets, secretsInCode } from './secrets'
import { matchingTemplate } from './templates'

const NOW = '2026-12-24T00:00:00.000Z'
const options = { id: 'copy', now: NOW }
const build = (id: string) =>
  projectTemplates.find((t) => t.meta.id === id)!.build({ id: 'p1', now: NOW })
const empty = () => createEmptyProject({ id: 'mine', now: NOW })
const all = { circuit: true, code: true, world: true, dashboard: true }
const valid = (doc: ProjectDocument) => parseProject(serializeProject(doc)).ok

/** Ids inside a document that point at nothing. */
function dangling(doc: ProjectDocument): string[] {
  const parts = new Set(doc.parts.map((p) => p.id))
  const files = new Set(doc.files.map((f) => f.path))
  return [
    ...doc.wires.flatMap((w) => [w.from.partInstanceId, w.to.partInstanceId]),
    ...doc.devices.map((d) => d.partInstanceId),
    ...doc.parts.flatMap((p) => (p.mount ? [p.mount.hostId] : [])),
    ...(doc.sensorCurves ?? []).map((c) => c.partInstanceId),
  ]
    .filter((id) => !parts.has(id))
    .concat(doc.devices.map((d) => d.mainFile).filter((f) => !files.has(f)))
}

describe('taking pieces out of a project', () => {
  it('names the kind', () => {
    expect(kindOf(all)).toBe('setup')
    expect(kindOf({ ...all, world: false })).toBe('circuit')
    expect(kindOf({ ...all, circuit: false, code: false })).toBe('world')
    expect(kindOf({ circuit: false, code: true, world: false, dashboard: false })).toBe('code')
    expect(kindOf({ circuit: false, code: false, world: false, dashboard: true })).toBeNull()
  })

  it.each(projectTemplates.map((t) => [t.meta.id, t] as const))(
    '%s: every piece is a valid project with nothing dangling',
    (_id, template) => {
      const doc = template.build({ id: 'p1', now: NOW })
      for (const choice of [
        all,
        { ...all, world: false },
        { circuit: true, code: false, world: false, dashboard: false },
        { circuit: false, code: false, world: true, dashboard: false },
        { circuit: false, code: true, world: false, dashboard: false },
      ]) {
        const taken = takePieces(doc, choice, options)
        expect(valid(taken)).toBe(true)
        expect(dangling(taken)).toEqual([])
      }
    },
  )

  it('leaves out private things', () => {
    const doc = build('parking-sensor')
    doc.realNetwork = { enabled: true, defaultRoute: 'real', hosts: [] }
    doc.files.push({ path: 'removed-board/main.py', content: 'old' })
    doc.scene.models = [{ name: 'Gate', sourcePath: 'C:\\Users\\Me\\gate.glb' } as never]
    const text = JSON.stringify(takePieces(doc, all, options))
    expect(text).not.toContain('realNetwork')
    expect(text).not.toContain('Users')
    expect(text).not.toContain('removed-board')
    expect(text).toContain('Gate')
  })

  it('describes the room', () => {
    expect(worldTexts(empty())).toEqual([])
    expect(availablePieces(empty())).toEqual({
      circuit: false,
      code: false,
      world: false,
      dashboard: false,
    })
    expect(worldTexts(build('parking-sensor')).join()).toContain('moving car')
  })
})

describe('adding to an open project', () => {
  const run = (target: ProjectDocument, content: unknown) => {
    const api = createProjectApi(target)
    const before = JSON.stringify(api.project)
    api.run('add_content', content)
    const after = api.project
    expect(valid(after)).toBe(true)
    expect(dangling(after)).toEqual([])
    api.undo()
    expect(JSON.stringify(api.project)).toBe(before)
    api.redo()
    expect(JSON.stringify(api.project)).toBe(JSON.stringify(after))
    return after
  }

  it.each(projectTemplates.map((t) => [t.meta.id, t] as const))(
    '%s: adds twice beside what is there, and undo takes it out',
    (_id, template) => {
      const doc = template.build({ id: 'p1', now: NOW })
      const item = takePieces(doc, { ...all, world: false }, options)
      const once = run(doc, circuitContent(doc, item))
      expect(once.parts.slice(0, doc.parts.length)).toEqual(doc.parts)
      expect(once.parts).toHaveLength(doc.parts.length * 2)
      expect(once.wires).toHaveLength(doc.wires.length * 2)
      expect(once.files).toHaveLength(doc.files.length + item.files.length)
      const right = Math.max(...doc.parts.map((p) => p.transform.position[0]))
      const left = Math.min(
        ...once.parts.slice(doc.parts.length).map((p) => p.transform.position[0]),
      )
      expect(left).toBeGreaterThan(right)
      expect(new Set(once.parts.map((p) => p.name)).size).toBe(
        once.parts.length - (doc.parts.length - new Set(doc.parts.map((p) => p.name)).size),
      )
      const world = takePieces(doc, { ...all, circuit: false, code: false }, options)
      const both = run(once, worldContent(world))
      expect(both.environment.lightLux).toBe(doc.environment.lightLux)
      expect(both.environment.people?.length ?? 0).toBe((doc.environment.people?.length ?? 0) * 2)
    },
  )

  it('puts Python files beside the ones a Pi has', () => {
    const doc = build('pi-camera-motion')
    const item = takePieces(
      doc,
      { circuit: false, code: true, world: false, dashboard: false },
      options,
    )
    const [source] = codeSources(item)
    const pi = doc.parts.find((p) => p.id === source!.board.id)!
    const next = run(
      doc,
      codeContent(doc, item, { [pi.id]: pi.id }, () => ''),
    )
    expect(next.parts).toHaveLength(doc.parts.length)
    expect(next.files.map((f) => f.path)).toContain(`${pi.id}/main-2.py`)
    expect(next.files.find((f) => f.path === `${pi.id}/main.py`)).toEqual(
      doc.files.find((f) => f.path === `${pi.id}/main.py`),
    )
  })

  it('replaces an Arduino sketch, or brings a new board', () => {
    const doc = build('sensor-shield-servo')
    const item = takePieces(
      doc,
      { circuit: false, code: true, world: false, dashboard: false },
      options,
    )
    const board = codeSources(item)[0]!.board
    const target = empty()
    target.parts = [{ ...board, id: 'uno-9' }]
    target.files = [{ path: 'uno-9/sketch.ino', content: 'mine' }]
    const replaced = run(
      target,
      codeContent(target, item, { [board.id]: 'uno-9' }, (id) => `${id}/sketch.ino`),
    )
    expect(replaced.parts).toHaveLength(1)
    expect(replaced.files[0]!.content).toBe(codeSources(item)[0]!.files[0]!.content)
    const added = run(
      target,
      codeContent(target, item, {}, () => ''),
    )
    expect(added.parts).toHaveLength(2)
    expect(added.files[0]!.content).toBe('mine')
  })
})

describe('passwords and keys', () => {
  it('finds real ones and leaves placeholders alone', () => {
    const code = [
      'const char* ssid = "HomeWifi";',
      'const char* password = "hunter22";',
      '#define WIFI_PASS "hunter22"',
      'WiFi.begin("HomeWifi", "hunter22");',
      'const char* pass = "your-password";',
      'String token = "{{MQTT_TOKEN}}";',
      'WiFi.begin(ssid, password);',
      'Serial.println("password ok");',
    ].join('\n')
    expect(secretsInCode(code).map((s) => s.line)).toEqual([2, 3, 4])
  })

  it('blanks the same value in the code and in the router, so both still match', () => {
    const doc = build('esp32-cam-stream')
    for (const p of doc.parts) if (p.properties.password) p.properties.password = 'hunter22'
    for (const f of doc.files) f.content = f.content.replaceAll('"secret"', '"hunter22"')
    const found = findSecrets(doc)
    expect(found.length).toBeGreaterThan(1)
    const clean = blankSecrets(
      doc,
      found.map((f) => f.value),
    )
    expect(findSecrets(clean)).toEqual([])
    expect(JSON.stringify(clean)).not.toContain('hunter22')
    expect(JSON.stringify(doc)).toContain('hunter22')
    expect(clean.parts.find((p) => p.partId === 'wifi_router')!.properties.password).toBe('secret')
  })

  it('blanks whole private keys', () => {
    const doc = empty()
    const key = '-----BEGIN PRIVATE KEY-----\nabc\ndef\n-----END PRIVATE KEY-----'
    doc.files = [{ path: 'a/main.py', content: `x = 1\nKEY = """${key}"""\nprint(x)` }]
    const [found] = findSecrets(doc)
    expect(found!.where).toBe('main.py, line 2')
    expect(blankSecrets(doc, [found!.value]).files[0]!.content).toBe(
      'x = 1\nKEY = """secret"""\nprint(x)',
    )
  })

  it('has nothing to say about the starter templates', () => {
    for (const t of projectTemplates)
      expect(findSecrets(t.build({ id: 'p1', now: NOW })), t.meta.id).toEqual([])
  })
})

it('knows an unchanged starter template', () => {
  const doc = build('greenhouse')
  doc.name = 'My greenhouse'
  doc.parts[0]!.transform.position = [1, 0, 1]
  expect(matchingTemplate(doc)).not.toBeNull()
  doc.files[0]!.content += '\n// mine'
  expect(matchingTemplate(doc)).toBeNull()
})

it('small helpers', () => {
  expect(isOlder('1.1.0', '1.2.0')).toBe(true)
  expect(isOlder('1.10.0', '1.9.3')).toBe(false)
  expect(isOlder('1.2.0', '1.2.0')).toBe(false)
  expect(isOlder('0.0.0-mock', '1.2.0')).toBe(false)
  expect(searchQuery("Green ho' | !x")).toBe('green:* & ho:* & x:*')
  expect(marketError(new Error('limit:live_listings:Take one down first.'))).toEqual({
    name: 'live_listings',
    message: 'Take one down first.',
  })
})
