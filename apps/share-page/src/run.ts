import { shallowReactive } from 'vue'
import { partCatalog } from '@cirku/parts'
import type { PartVisualState } from '@cirku/parts/sdk'
import type { PartInstance, ProjectDocument } from '@cirku/project-format'
import type { Vec3, ViewportFire, ViewportPartItem, ViewportWater } from '@cirku/scene'
import {
  isBenchSupplyManifest,
  resolveBenchSupplySettings,
  type BenchSupplyEvaluation,
  type BenchSupplySettings,
} from '@cirku/sim-core'
import { buildBenchSupplyViewState, turnBenchSupplyKnob } from '@/services/benchSupply'
import { BuzzerAudioController, buzzerTones } from '@/services/buzzerAudio'
import { SerialLineBuffer, type SerialOutputLine } from '@/services/serialBuffer'
import { plain, sessionProjectConfig } from '@/services/simSession'
import { viewportLiveState } from '@/services/viewportVisuals'
import {
  buildWorldSimulationFromProject,
  evaluateCurrentHour,
  evaluatePeopleForProject,
  getDayNightSettings,
} from '@/services/worldService'
import { createSimEngine, type SimEngine } from '@/sim/simEngine'
import type { SimBoardConfig, SimBoardLedState, SimSnapshot } from '@/sim/simTypes'

/*
 * Runs a shared project with the app's own simulation (ADR-113). Loaded only when the page needs it
 * (App.vue imports it on demand), and nothing here is ever saved: Stop or a reload starts over.
 */

export { planRun, type RunPlan } from './runPlan'

export type RunStatus = 'idle' | 'starting' | 'running' | 'paused'

const SERIAL_LINES = 500

/** What a part shows and does while the project runs. */
export type LivePart = Omit<Partial<ViewportPartItem>, 'id' | 'partId' | 'name'>

export type Run = ReturnType<typeof createRun>

export function createRun(doc: ProjectDocument, boards: readonly SimBoardConfig[]) {
  const partById = new Map(doc.parts.map((p) => [p.id, p]))
  const world = buildWorldSimulationFromProject(doc, 1)
  const dayNight = getDayNightSettings(doc.environment)
  const audio = new BuzzerAudioController()
  const serialBuffers = new Map<string, SerialLineBuffer>()
  let engine: SimEngine | null = null

  const nothingLive = () => ({
    status: 'idle' as RunStatus,
    timeNs: 0n,
    leds: {} as Readonly<Record<string, number>>,
    boardLeds: {} as Readonly<Record<string, SimBoardLedState>>,
    visuals: {} as Readonly<Record<string, PartVisualState>>,
    supplies: {} as Readonly<Record<string, BenchSupplyEvaluation>>,
    pins: {} as NonNullable<SimSnapshot['pinReadings']>,
    water: null as ViewportWater['state'],
    fire: null as ViewportFire['state'],
    people: evaluatePeopleForProject(doc, 0n, world),
    hour: evaluateCurrentHour(doc, 0n),
    pressed: new Set<string>() as ReadonlySet<string>,
    touched: new Set<string>() as ReadonlySet<string>,
    keys: {} as Readonly<Record<string, readonly string[]>>,
    irKeys: {} as Readonly<Record<string, string | null>>,
    cards: {} as Readonly<Record<string, Vec3>>,
  })
  const state = shallowReactive({
    ...nothingLive(),
    error: '',
    /** Printed lines per board; kept after Stop so they can still be read. */
    serial: {} as Readonly<Record<string, readonly SerialOutputLine[]>>,
    // Knobs and switches stay where the visitor left them, as in the app.
    pots: {} as Readonly<Record<string, number>>,
    switches: {} as Readonly<Record<string, 0 | 1>>,
    dips: {} as Readonly<Record<string, readonly boolean[]>>,
    benches: {} as Readonly<Record<string, BenchSupplySettings>>,
  })

  const isLive = () => state.status === 'running' || state.status === 'paused'
  const property = (part: PartInstance | undefined, key: string): unknown =>
    part?.properties[key] ?? (part && partCatalog.get(part.partId)?.properties?.[key])

  function potRatio(id: string): number {
    const angle = partById.get(id)?.properties.angle_deg
    const start = typeof angle === 'number' ? Math.min(1, Math.max(0, angle / 270)) : 0.5
    return state.pots[id] ?? start
  }

  function benchSettings(part: PartInstance): BenchSupplySettings {
    return resolveBenchSupplySettings(part, partCatalog.get(part.partId), state.benches[part.id])
  }

  function apply(snap: SimSnapshot) {
    if (state.status === 'idle') return
    state.timeNs = snap.simTimeNs
    if (snap.leds) state.leds = snap.leds
    if (snap.boardLeds) state.boardLeds = snap.boardLeds
    if (snap.visuals) state.visuals = snap.visuals
    if (snap.supplies) state.supplies = snap.supplies
    if (snap.pinReadings) state.pins = snap.pinReadings
    if (snap.water) state.water = snap.water
    if (snap.fire) state.fire = snap.fire
    if (state.people.length > 0) {
      state.people = evaluatePeopleForProject(doc, snap.simTimeNs, world)
    }
    state.hour = evaluateCurrentHour(doc, snap.simTimeNs)
    if (snap.uart.length > 0) {
      const serial = { ...state.serial }
      for (const { boardId, bytes, timesNs } of snap.uart) {
        let buffer = serialBuffers.get(boardId)
        if (!buffer) serialBuffers.set(boardId, (buffer = new SerialLineBuffer(SERIAL_LINES)))
        serial[boardId] = buffer.pushBytes(Uint8Array.from(bytes), timesNs.at(-1) ?? 0n)
      }
      state.serial = serial
    }
    if (state.status === 'running') audio.update(buzzerTones(state.visuals))
    if (snap.error) fail(snap.error)
  }

  function fail(message: string) {
    stop()
    state.error = message
  }

  async function play() {
    if (state.status === 'starting' || state.status === 'running') return
    audio.unlock()
    if (state.status === 'paused' && engine) {
      state.status = 'running'
      await engine.run(1)
      return
    }
    state.error = ''
    state.serial = {}
    serialBuffers.clear()
    state.status = 'starting'
    const next = createSimEngine({
      onSnapshot: (snap) => {
        if (engine === next) apply(snap)
      },
      onError: (message) => {
        if (engine === next) fail(message)
      },
      // No picture: the camera shows its test picture, and the board never waits for one.
      cameraRequester: (request) =>
        engine?.answerCameraFrame(request.cameraId, null, request.timeNs),
    })
    engine = next
    try {
      await next.init({
        ...sessionProjectConfig(doc, partCatalog),
        boards,
        // Scripts of custom parts and the real internet stay off for visitors.
        customBehaviours: [],
        realNetwork: undefined,
        pressedButtons: [],
        potRatios: state.pots,
        benchSupplies: state.benches,
        switchPositions: state.switches,
        dipStates: plain(state.dips) as Record<string, boolean[]>,
        pressedKeypadKeys: {},
        touchedParts: [],
      })
      if (engine !== next) return
      state.status = 'running'
      await next.run(1)
    } catch (err) {
      if (engine === next) fail(err instanceof Error ? err.message : String(err))
    }
  }

  function pause() {
    if (state.status !== 'running') return
    state.status = 'paused'
    audio.silence()
    void engine?.pause()
  }

  function stop() {
    engine?.dispose()
    engine = null
    audio.silence()
    Object.assign(state, nothingLive())
  }

  /** Copy of a set with one id in or out. */
  function withId(set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> {
    const next = new Set(set)
    if (on) next.add(id)
    else next.delete(id)
    return next
  }

  // --- what the visitor does in the 3D view ---

  function pressButton(id: string, on: boolean) {
    if (!isLive()) return
    state.pressed = withId(state.pressed, id, on)
    void engine?.setButtonPressed(id, on)
  }

  function turnPot(id: string, ratio: number) {
    const value = Math.min(1, Math.max(0, ratio))
    state.pots = { ...state.pots, [id]: value }
    void engine?.setPotRatio(id, value)
  }

  function toggleSwitch(id: string) {
    const position = state.switches[id] === 1 ? 0 : 1
    state.switches = { ...state.switches, [id]: position }
    void engine?.setSwitchPosition(id, position)
  }

  function toggleDip(id: string, index: number) {
    const next = [...(state.dips[id] ?? [false, false, false, false])]
    next[index] = !next[index]
    state.dips = { ...state.dips, [id]: next }
    void engine?.setDipSwitch(id, index, next[index])
  }

  function pressKey(id: string, key: string, on: boolean) {
    if (!isLive()) return
    state.keys = { ...state.keys, [id]: [...withId(new Set(state.keys[id]), key, on)] }
    void engine?.setKeypadKeyPressed(id, key, on)
  }

  function touch(id: string, on: boolean) {
    if (!isLive()) return
    const toggles = property(partById.get(id), 'mode') === 'toggle'
    if (toggles && !on) return
    const active = toggles ? !state.touched.has(id) : on
    state.touched = withId(state.touched, id, active)
    void engine?.setTouchActive(id, active)
  }

  function moveCard(id: string, position: Vec3) {
    if (!isLive()) return
    state.cards = { ...state.cards, [id]: position }
    void engine?.setRfidCard(id, { kind: 'move', position })
  }

  function pressRemote(id: string, key: string, on: boolean) {
    if (!isLive()) return
    state.irKeys = { ...state.irKeys, [id]: on ? key : null }
    if (!on) return
    const part = partById.get(id)
    const address = property(part, 'address')
    const command = (property(part, 'keys') as Record<string, number> | undefined)?.[key]
    if (typeof command === 'number') {
      void engine?.triggerIrKey(typeof address === 'number' ? address : 0, command)
    }
  }

  function setBench(
    id: string,
    change: (now: BenchSupplySettings) => Partial<BenchSupplySettings>,
  ) {
    const part = partById.get(id)
    if (!part) return
    const now = benchSettings(part)
    const next = resolveBenchSupplySettings(part, partCatalog.get(part.partId), {
      ...now,
      ...change(now),
    })
    state.benches = { ...state.benches, [id]: next }
    void engine?.setBenchSupply(id, plain(next))
  }

  function livePart(id: string): LivePart {
    const part = partById.get(id)
    if (!part) return {}
    const io = state.pins[id]?.IO
    return {
      ledBrightness: state.leds[id] ?? 0,
      boardLeds: state.boardLeds[id],
      ...viewportLiveState(state.visuals[id], isLive()),
      pressed: state.pressed.has(id),
      potRatio: potRatio(id),
      switchPosition: state.switches[id] ?? 0,
      dipState: state.dips[id],
      pressedKeypadKeys: state.keys[id],
      touchLit:
        part.partId === 'touch_ttp223' &&
        state.touched.has(id) &&
        io !== undefined &&
        io.tone !== 'floating',
      pressedIrKey: state.irKeys[id] ?? null,
      benchSupply: isBenchSupplyManifest(partCatalog.get(part.partId))
        ? buildBenchSupplyViewState(benchSettings(part), state.supplies[id])
        : undefined,
      ...(state.cards[id] ? { position: state.cards[id] } : {}),
    }
  }

  return {
    state,
    isLive,
    /** The light follows the time of day only when the project uses it. */
    usesDayNight: dayNight.enabled || Math.abs(dayNight.startHour - 12) > 0.01,
    rain: doc.environment.water?.rain ?? 'off',
    play,
    pause,
    stop,
    livePart,
    pressButton,
    turnPot,
    toggleSwitch,
    toggleDip,
    pressKey,
    touch,
    moveCard,
    pressRemote,
    turnBenchKnob: (id: string, control: 'voltage' | 'current', steps: number, fine: boolean) =>
      setBench(id, (now) => turnBenchSupplyKnob(now, control, steps, fine)),
    toggleBenchOutput: (id: string) => setBench(id, (now) => ({ outputOn: !now.outputOn })),
  }
}
