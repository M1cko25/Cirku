// Writes the step 3.10 speed-check project: a furnished room model, a walking person, a fast
// day/night cycle and 50 parts, including an Uno wired to a PIR (D2) and a DHT22 (D4) running a
// real sketch. The same file serves the Phase 3 exit-gate check.
// Usage: node tools/perf/make-world-perf-project.mjs [out=apps/desktop/perf/world-fifty-parts.cirku]
//        [roomOut=apps/desktop/perf/perf-room.glb] [--fire normal|worst]
// --fire normal adds one small fire with smoke; --fire worst adds 8 fires, heavy smoke and heavy
// rain with the camera in the smoke (Fire and Smoke Simulation v1, section F).
// Deterministic: same ids, order, positions and room geometry every run.
import { readdirSync, readFileSync, existsSync, writeFileSync, mkdirSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { Document, NodeIO } from '@gltf-transform/core'

const args = process.argv.slice(2)
const fireAt = args.indexOf('--fire')
const FIRE = fireAt >= 0 ? args.splice(fireAt, 2)[1] : null
if (fireAt >= 0 && !['normal', 'worst'].includes(FIRE)) throw new Error('--fire normal|worst')
const out = args[0] ?? 'apps/desktop/perf/world-fifty-parts.cirku'
const roomOut = args[1] ?? 'apps/desktop/perf/perf-room.glb'
const PART_COUNT = 50

// ---------------------------------------------------------------- room model (metres, Y up)
// 5 m × 5 m × 2.6 m room centred on x/z with the floor top at y = 0, like an imported room.
const ROOM = { halfX: 2.5, halfZ: 2.5, height: 2.6, wall: 0.1 }

/** Mesh builder: positions, normals and indices for one material. */
function makeBuilder() {
  return { pos: [], nrm: [], idx: [] }
}

function addQuad(b, a, c, d, e, n) {
  const base = b.pos.length / 3
  b.pos.push(...a, ...c, ...d, ...e)
  for (let i = 0; i < 4; i++) b.nrm.push(...n)
  b.idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
}

function addBox(b, [x0, y0, z0], [x1, y1, z1]) {
  addQuad(b, [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0])
  addQuad(b, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0])
  addQuad(b, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1])
  addQuad(b, [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1])
  addQuad(b, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0])
  addQuad(b, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0])
}

function addCylinder(b, [cx, y0, cz], radius, height, segments = 32) {
  const base = b.pos.length / 3
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2
    const nx = Math.cos(a)
    const nz = Math.sin(a)
    b.pos.push(cx + nx * radius, y0, cz + nz * radius, cx + nx * radius, y0 + height, cz + nz * radius)
    b.nrm.push(nx, 0, nz, nx, 0, nz)
  }
  for (let i = 0; i < segments; i++) {
    const k = base + i * 2
    b.idx.push(k, k + 1, k + 3, k, k + 3, k + 2)
  }
  const top = b.pos.length / 3
  b.pos.push(cx, y0 + height, cz)
  b.nrm.push(0, 1, 0)
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2
    b.pos.push(cx + Math.cos(a) * radius, y0 + height, cz + Math.sin(a) * radius)
    b.nrm.push(0, 1, 0)
  }
  for (let i = 0; i < segments; i++) b.idx.push(top, top + i + 2, top + i + 1)
}

function addSphere(b, [cx, cy, cz], radius, wSeg = 64, hSeg = 48) {
  const base = b.pos.length / 3
  for (let y = 0; y <= hSeg; y++) {
    const v = y / hSeg
    for (let x = 0; x <= wSeg; x++) {
      const u = x / wSeg
      const nx = -Math.cos(u * Math.PI * 2) * Math.sin(v * Math.PI)
      const ny = Math.cos(v * Math.PI)
      const nz = Math.sin(u * Math.PI * 2) * Math.sin(v * Math.PI)
      b.pos.push(cx + nx * radius, cy + ny * radius, cz + nz * radius)
      b.nrm.push(nx, ny, nz)
    }
  }
  for (let y = 0; y < hSeg; y++) {
    for (let x = 0; x < wSeg; x++) {
      const a = base + y * (wSeg + 1) + x
      const c = a + wSeg + 1
      b.idx.push(a, c, a + 1, c, c + 1, a + 1)
    }
  }
}

/** Finely tessellated rug with a tiny deterministic ripple (scan-like triangle density). */
function addRug(b, [x0, z0], [x1, z1], y, n) {
  const base = b.pos.length / 3
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      const x = x0 + ((x1 - x0) * i) / n
      const z = z0 + ((z1 - z0) * j) / n
      const ripple = 0.002 * Math.sin(i * 0.9) * Math.cos(j * 0.7)
      b.pos.push(x, y + 0.004 + ripple, z)
      b.nrm.push(0, 1, 0)
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = base + j * (n + 1) + i
      const c = a + n + 1
      b.idx.push(a, c, a + 1, c, c + 1, a + 1)
    }
  }
}

const meshes = {
  floor: { color: [0.55, 0.42, 0.3], b: makeBuilder() },
  walls: { color: [0.86, 0.85, 0.82], b: makeBuilder() },
  wood: { color: [0.45, 0.3, 0.18], b: makeBuilder() },
  fabric: { color: [0.25, 0.32, 0.45], b: makeBuilder() },
  books: { color: [0.6, 0.2, 0.18], b: makeBuilder() },
  metal: { color: [0.7, 0.7, 0.72], b: makeBuilder() },
  plant: { color: [0.2, 0.45, 0.2], b: makeBuilder() },
  rug: { color: [0.62, 0.55, 0.45], b: makeBuilder() },
}

const { halfX: hx, halfZ: hz, height: H, wall: W } = ROOM
const colliders = []
function wallBox(id, min, max) {
  addBox(meshes.walls.b, min, max)
  colliders.push({ id, min, max, kind: 'room' })
}
addBox(meshes.floor.b, [-hx, -0.05, -hz], [hx, -0.001, hz])
wallBox('wall-north', [-hx - W, 0, -hz - W], [hx + W, H, -hz])
wallBox('wall-west', [-hx - W, 0, -hz], [-hx, H, hz])
wallBox('wall-east', [hx, 0, -hz], [hx + W, H, hz])
// South wall with a window gap (two halves and a lintel/sill).
wallBox('wall-south-l', [-hx - W, 0, hz], [-0.7, H, hz + W])
wallBox('wall-south-r', [0.7, 0, hz], [hx + W, H, hz + W])
addBox(meshes.walls.b, [-0.7, 0, hz], [0.7, 0.9, hz + W])
addBox(meshes.walls.b, [-0.7, 2.1, hz], [0.7, H, hz + W])

// Bookshelf on the west wall: frame + 5 shelves × 40 books.
addBox(meshes.wood.b, [-hx, 0, -1.6], [-hx + 0.35, 2.0, -1.55])
addBox(meshes.wood.b, [-hx, 0, -0.05], [-hx + 0.35, 2.0, 0])
for (let s = 0; s < 6; s++) addBox(meshes.wood.b, [-hx, s * 0.38, -1.6], [-hx + 0.35, s * 0.38 + 0.02, 0])
for (let s = 0; s < 5; s++) {
  for (let i = 0; i < 40; i++) {
    const z = -1.55 + i * 0.037
    const h = 0.22 + ((i * 7 + s * 3) % 9) * 0.012
    addBox(meshes.books.b, [-hx + 0.03, s * 0.38 + 0.02, z], [-hx + 0.3, s * 0.38 + 0.02 + h, z + 0.032])
  }
}

// Sofa on the east wall.
addBox(meshes.fabric.b, [hx - 0.9, 0, -1.2], [hx, 0.42, 0.9])
addBox(meshes.fabric.b, [hx - 0.25, 0.42, -1.2], [hx, 0.85, 0.9])
addBox(meshes.fabric.b, [hx - 0.9, 0.42, -1.2], [hx - 0.25, 0.62, -1.0])
addBox(meshes.fabric.b, [hx - 0.9, 0.42, 0.7], [hx - 0.25, 0.62, 0.9])
colliders.push({ id: 'sofa', min: [hx - 0.9, 0, -1.2], max: [hx, 0.85, 0.9], kind: 'room' })

// Dining table + 4 chairs in the north-east corner, round legs.
const table = { x: 1.2, z: -1.6 }
addBox(meshes.wood.b, [table.x - 0.6, 0.72, table.z - 0.4], [table.x + 0.6, 0.76, table.z + 0.4])
for (const [dx, dz] of [[-0.55, -0.35], [0.55, -0.35], [-0.55, 0.35], [0.55, 0.35]]) {
  addCylinder(meshes.wood.b, [table.x + dx, 0, table.z + dz], 0.025, 0.72, 24)
}
for (const [dx, dz] of [[-0.35, -0.65], [0.35, -0.65], [-0.35, 0.65], [0.35, 0.65]]) {
  const cx = table.x + dx
  const cz = table.z + dz
  addBox(meshes.wood.b, [cx - 0.2, 0.44, cz - 0.2], [cx + 0.2, 0.47, cz + 0.2])
  const back = dz < 0 ? cz - 0.2 : cz + 0.17
  addBox(meshes.wood.b, [cx - 0.2, 0.47, back], [cx + 0.2, 0.9, back + 0.03])
  for (const [lx, lz] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) {
    addCylinder(meshes.metal.b, [cx + lx, 0, cz + lz], 0.012, 0.44, 16)
  }
}
colliders.push({
  id: 'table',
  min: [table.x - 0.6, 0, table.z - 0.4],
  max: [table.x + 0.6, 0.76, table.z + 0.4],
  kind: 'room',
})

// Floor lamp (high-poly shade) and three potted plants (sphere foliage).
addCylinder(meshes.metal.b, [-1.9, 0, 1.9], 0.15, 0.03, 48)
addCylinder(meshes.metal.b, [-1.9, 0.03, 1.9], 0.015, 1.5, 24)
addSphere(meshes.metal.b, [-1.9, 1.62, 1.9], 0.18, 96, 64)
for (const [px, pz] of [[2.1, 2.1], [-2.1, -2.1], [2.1, -2.1]]) {
  addCylinder(meshes.wood.b, [px, 0, pz], 0.16, 0.35, 48)
  addSphere(meshes.plant.b, [px, 0.62, pz], 0.3, 72, 48)
}

// Rug in the middle of the room (scan-like density: 150 × 150 cells).
addRug(meshes.rug.b, [-1.4, -1.0], [1.4, 1.8], 0, 150)

function buildRoomGlb() {
  const doc = new Document()
  const buffer = doc.createBuffer()
  const scene = doc.createScene('Room')
  let triangles = 0
  for (const [name, { color, b }] of Object.entries(meshes)) {
    const material = doc
      .createMaterial(name)
      .setBaseColorFactor([...color, 1])
      .setRoughnessFactor(0.85)
      .setMetallicFactor(name === 'metal' ? 0.6 : 0)
    const vertexCount = b.pos.length / 3
    const indices = vertexCount > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx)
    const prim = doc
      .createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(b.pos)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(b.nrm)).setBuffer(buffer))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(indices).setBuffer(buffer))
      .setMaterial(material)
    triangles += b.idx.length / 3
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim)))
  }
  return { doc, triangles }
}

// ---------------------------------------------------------------- parts
const root = 'packages/parts/src'
const library = []
for (const category of readdirSync(root).sort()) {
  const dir = join(root, category)
  if (!statSync(dir).isDirectory()) continue
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name, 'part.json')
    if (entry.isDirectory() && existsSync(file)) library.push(JSON.parse(readFileSync(file, 'utf8')))
  }
}
library.sort((a, b) => a.id.localeCompare(b.id))
const byId = new Map(library.map((p) => [p.id, p]))

const hex = (n) => n.toString(16).padStart(12, '0')
const uuid = (n) => `00000000-0000-4000-8000-${hex(n)}`
const identity = [0, 0, 0, 1]
const now = '2026-12-16T00:00:00.000Z'

function instance(n, partId, name, position, properties = {}) {
  if (!byId.has(partId)) throw new Error(`unknown part ${partId}`)
  return {
    id: uuid(n),
    partId,
    name,
    transform: { position, rotation: identity, scale: 1 },
    properties,
    pinLabels: {},
  }
}

// The exit-gate trio sits in front of the grid; the PIR looks along +Z towards the person's path.
const uno = instance(1, 'uno', 'Uno 1', [0, 0, 0.3])
const pir = instance(2, 'pir_hcsr501', 'PIR 1', [-0.12, 0, 0.42])
const dht = instance(3, 'dht22', 'DHT22 1', [0.12, 0, 0.42])
const instances = [uno, pir, dht]

const fillers = library.filter((p) => !['uno', 'pir_hcsr501', 'dht22'].includes(p.id))
const cols = 10
const spacing = 0.08
const fillerCount = PART_COUNT - instances.length
for (let i = 0; i < fillerCount; i++) {
  const def = fillers[i % fillers.length]
  const col = i % cols
  const row = Math.floor(i / cols)
  instances.push(
    instance(
      100 + i,
      def.id,
      `${def.name.split(' (')[0]} ${Math.floor(i / fillers.length) + 1}`,
      [(col - (cols - 1) / 2) * spacing, 0, -0.1 - row * spacing],
    ),
  )
}

let wireN = 1000
const wire = (from, fromPin, to, toPin, color) => ({
  id: uuid(wireN++),
  from: { partInstanceId: from.id, pinId: fromPin },
  to: { partInstanceId: to.id, pinId: toPin },
  color,
  bends: [],
})
const wires = [
  wire(pir, 'VCC', uno, '5V', '#dc2626'),
  wire(pir, 'GND', uno, 'GND_1', '#18181b'),
  wire(pir, 'OUT', uno, 'D2', '#2563eb'),
  // One wire end per pin: the DHT22 takes 5 V from the ICSP header.
  wire(dht, 'VCC', uno, 'ICSP_5V', '#dc2626'),
  wire(dht, 'GND', uno, 'GND_2', '#18181b'),
  wire(dht, 'DATA', uno, 'D4', '#16a34a'),
]

const sketchPath = `${uno.id}/sketch.ino`
const sketch = `// Phase 3 exit gate: PIR on D2 reacts to the walking person, DHT22 on D4 follows day/night.
#include <DHT.h>

const int PIR_PIN = 2;
const int DHT_PIN = 4;
const int LED_PIN = 13;
DHT dht(DHT_PIN, DHT22);
unsigned long lastReport = 0;
int lastMotion = -1;

void setup() {
  Serial.begin(9600);
  pinMode(PIR_PIN, INPUT);
  pinMode(LED_PIN, OUTPUT);
  dht.begin();
  Serial.println("Room monitor ready");
}

void loop() {
  int motion = digitalRead(PIR_PIN);
  digitalWrite(LED_PIN, motion);
  if (motion != lastMotion) {
    Serial.println(motion ? "Motion: someone is here" : "Motion: clear");
    lastMotion = motion;
  }
  if (millis() - lastReport >= 2000) {
    lastReport = millis();
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    Serial.print("Temp ");
    Serial.print(t, 1);
    Serial.print(" C  Humidity ");
    Serial.print(h, 0);
    Serial.println(" %");
  }
}
`

// ---------------------------------------------------------------- write
const { doc, triangles } = buildRoomGlb()
const glb = await new NodeIO().writeBinary(doc)
mkdirSync(dirname(roomOut), { recursive: true })
writeFileSync(roomOut, glb)

const project = {
  schemaVersion: 1,
  id: '00000000-0000-4000-8000-0000000000bb',
  name: 'Perf check: room + person + day/night (50 parts)',
  createdAt: now,
  updatedAt: now,
  parts: instances,
  devices: [{ id: uuid(900), partInstanceId: uno.id, language: 'arduino', mainFile: sketchPath }],
  wires,
  scene: {
    camera: { preset: 'orbit', position: [1.6, 1.5, 2.2], target: [0, 0.2, 0.6] },
    gridSnapM: 0.005,
    models: [
      {
        id: uuid(800),
        name: 'Perf room',
        sourceFileName: 'perf-room.glb',
        sourceFormat: 'glb',
        unitScale: 'm',
        glbBase64: Buffer.from(glb).toString('base64'),
        transform: { position: [0, 0, 0], rotation: identity, scale: 1 },
        orientationDeg: [0, 0, 0],
        locked: true,
        visible: true,
        role: 'room',
        sizeM: [2 * (hx + W), H, 2 * (hz + W)],
        triangleCount: triangles,
        setup: { surfaces: [], mountPoints: [], movingParts: [], colliders },
      },
    ],
  },
  environment: {
    temperatureC: 24,
    humidityPct: 55,
    lightLux: 300,
    // A 1-minute day so the DHT22 and the lighting visibly change during a short check.
    dayNight: { enabled: true, startHour: 6, dayLengthPreset: '1m', dayLengthSimSeconds: 60 },
    people: [
      {
        id: uuid(700),
        name: 'Person 1',
        waypoints: [
          [-1.6, 0, 1.6],
          [1.6, 0, 1.6],
        ],
        speedPreset: 'walk',
        speedMps: 1.2,
        loopMode: 'ping-pong',
        paused: false,
        visible: true,
      },
    ],
  },
  files: [{ path: sketchPath, content: sketch }],
}

if (FIRE) {
  const worst = FIRE === 'worst'
  project.environment.fire = {
    roomM: [5, 5, 2.6],
    clearing: worst ? 'slow' : 'normal',
    items: Array.from({ length: worst ? 8 : 1 }, (_, i) => ({
      id: `fire-${i + 1}`,
      name: `Fire ${i + 1}`,
      kind: 'fire',
      // Around the parts, clear of them.
      position: [Math.cos((i * Math.PI) / 4) * 1.1, 0, 0.6 + Math.sin((i * Math.PI) / 4) * 1.1],
      sizeM: worst ? 0.4 : 0.2,
      smoke: worst ? 1 : 0.2,
    })),
  }
  if (worst) {
    project.environment.water = { rain: 'heavy', rainHourSec: 3600 }
    project.scene.camera = { preset: 'orbit', position: [1.2, 1.7, 1.9], target: [0, 0.8, 0.4] }
  }
}

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify(project, null, 2) + '\n')
console.log(
  `wrote ${out}: ${instances.length} parts, ${wires.length} wires, room ${triangles} triangles ` +
    `(${(glb.byteLength / 1024).toFixed(0)} KB, also ${roomOut})`,
)
