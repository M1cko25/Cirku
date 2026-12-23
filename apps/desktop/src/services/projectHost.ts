import type { CompileSketchResult, Platform } from '@cirku/ui'
import { partCatalog, type PartManifest } from '@cirku/parts'
import { cameraPictureSource, isDeterministicPictureSource } from '@cirku/parts/camera'
import { CommandError, draftToPackage } from '@cirku/project-api'
import { trimmersOf, trimmerValueAt, type PartControl } from '@cirku/parts/sdk'
import { renderSpecPng } from '@cirku/parts/spec'
import { buildPartSpecInWorker } from '@cirku/scene'
import { useAuthStore } from '@/stores/auth'
import { useCloudPartsStore } from '@/stores/cloudParts'
import { useCustomPartDraftsStore } from '@/stores/customPartDrafts'
import { useCustomPartsStore } from '@/stores/customParts'
import { useEditorStore } from '@/stores/editor'
import { useHardwareStore } from '@/stores/hardware'
import { useToastsStore } from '@/stores/toasts'
import type {
  CompileReport,
  PartDatasheet,
  ProjectHost,
  SimStatusInfo,
  WorldEventInput,
} from '@cirku/project-api'
import { MAX_BURNING, waterItems } from '@cirku/project-format'
import { evaluateCircuitErc } from '@/services/ercService'
import { captureViewportThumbnail } from '@/services/viewportCapture'
import { getEffectiveManifestCatalog, listCatalogParts } from '@/services/partsCatalog'
import { useCompilerStore } from '@/stores/compiler'
import { testBehaviourScript } from '@/services/behaviourSandbox'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore, type SimSpeed } from '@/stores/simulation'

function toReport(boardId: string, r: CompileSketchResult): CompileReport {
  return {
    boardId,
    ok: r.success,
    sizeBytes: r.sizeBytes,
    diagnostics: r.diagnostics.map((d) => ({
      severity: d.severity,
      file: d.file || undefined,
      line: d.line || undefined,
      message: d.message,
    })),
    summary: r.success
      ? `Compiled${r.cached ? ' (cached)' : ''} in ${(r.durationMs / 1000).toFixed(1)} s`
      : `${r.diagnostics.filter((d) => d.severity === 'error').length || 1} error(s)`,
  }
}

function toDatasheet(m: PartManifest): PartDatasheet {
  return {
    id: m.id,
    name: m.name,
    category: m.category,
    fidelity: m.fidelity,
    ...(m.description ? { description: m.description } : {}),
    ...(m.info ? { info: m.info } : {}),
    properties: m.properties ?? {},
    ...(m.controls?.length ? { controls: m.controls.map(describeControl) } : {}),
    pins: m.pins.map((p) => ({
      id: p.id,
      label: p.label,
      type: p.type,
      voltage: p.voltage,
      direction: p.direction,
    })),
  }
}

/** What an AI needs to work a control with `trigger_event` kind `set_control`. */
function describeControl(c: PartControl) {
  return {
    id: c.id,
    kind: c.kind,
    label: c.label,
    ...(c.kind === 'slider' || c.kind === 'number' ? { min: c.min, max: c.max, step: c.step } : {}),
    ...(c.kind === 'tap' ? { objects: c.objects.map((o) => o.name) } : {}),
  }
}

/** Why `set_control` was refused, with the controls the part does have. */
function controlErrorText(partInstanceId: string, controlId: string): string {
  const part = useProjectStore().project.parts.find((p) => p.id === partInstanceId)
  if (!part) return `There is no part "${partInstanceId}" in the project.`
  const controls = getEffectiveManifestCatalog().get(part.partId)?.controls ?? []
  const control = controls.find((c) => c.id === controlId)
  if (control) return `That value does not fit ${JSON.stringify(describeControl(control))}.`
  return controls.length > 0
    ? `"${part.name}" has no control "${controlId}". It has: ${controls.map((c) => c.id).join(', ')}.`
    : `"${part.name}" has no controls of its own.`
}

/** `set_potentiometer`: a potentiometer part, or the onboard screw of a module. */
async function turnPotentiometer(partId: string, ratio: number, screw?: string): Promise<void> {
  const sim = useSimulationStore()
  const part = useProjectStore().project.parts.find((p) => p.id === partId)
  const trimmers = part
    ? trimmersOf(part.partId, getEffectiveManifestCatalog().get(part.partId))
    : []
  if (trimmers.length === 0) {
    if (screw !== undefined) {
      throw new CommandError(`"${part?.name ?? partId}" has no onboard potentiometer.`)
    }
    return sim.setPotRatio(partId, ratio)
  }
  const trimmer = screw === undefined ? trimmers[0]! : trimmers.find((t) => t.id === screw)
  if (!trimmer) {
    throw new CommandError(
      `"${part!.name}" has no potentiometer "${screw}". It has: ${trimmers.map((t) => t.id).join(', ')}.`,
    )
  }
  await sim.setTrimmer(partId, trimmer.id, trimmerValueAt(trimmer, ratio))
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/**
 * The Project API's view of the running app (ADR-056): simulation, compiler, network and viewport
 * through the Pinia stores, the same code paths the Run button and the Code tab use.
 * Call inside a component or after Pinia is installed.
 */
export function createProjectHost(platform: Platform): ProjectHost {
  const projectStore = useProjectStore()
  const sim = useSimulationStore()
  const compiler = useCompilerStore()
  const network = useNetworkStore()

  const status = (): SimStatusInfo => ({
    status: sim.status,
    speed: sim.speed,
    simTimeSeconds: Number(sim.simTimeNs) / 1e9,
    error: sim.lastError,
  })

  return {
    partLibrary: () => getEffectiveManifestCatalog(),
    getCustomPartDraft: (partId) => useCustomPartDraftsStore().get(partId),
    putCustomPartDraft: (draft) => useCustomPartDraftsStore().put(draft),
    async testBehaviourScript(script, pinIds, controls) {
      const r = await testBehaviourScript(script, pinIds, controls)
      return r.ok
        ? {
            ok: true,
            reads: [...(r.summary?.reads ?? [])],
            controls: [...(r.summary?.controls ?? [])],
            drives: [...(r.summary?.drives ?? [])].map((d) => ({ ...d })),
          }
        : { ok: false, message: r.message }
    },
    async saveCustomPartLocal(draft) {
      const customParts = useCustomPartsStore()
      const { glbBytes, geometry } = await buildPartSpecInWorker(draft.spec)
      const thumbnailPng = renderSpecPng(geometry, { width: 160, height: 160, pinDots: false }).png
      const pkg = draftToPackage(draft, {
        modelGlb: glbBytes,
        thumbnailPng,
        now: new Date().toISOString(),
      })
      const replaced = customParts.get(draft.partId)?.source === 'local'
      if (!(await customParts.save(platform, pkg))) {
        throw new Error(customParts.lastError ?? 'Could not save the part.')
      }
      return { partId: draft.partId, name: draft.name, replaced }
    },
    async requestCustomPartUpload(partId, visibility) {
      const auth = useAuthStore()
      if (!auth.isSignedIn) return { status: 'not_signed_in' }
      const record = useCustomPartsStore().get(partId)
      if (!record || record.source !== 'local') return { status: 'no_such_part' }
      // Never uploads by itself: show the part under My parts; the user picks the visibility there.
      const editor = useEditorStore()
      if (editor.activeLeftTab !== 'parts' || editor.leftCollapsed) editor.selectLeftTab('parts')
      useCloudPartsStore().focusMyParts()
      const name = record.pkg.manifest.name
      useToastsStore().show(
        `An AI app would like to share "${name}" (${visibility}). Choose its visibility under My parts to upload it.`,
        'info',
        10000,
      )
      return {
        status: 'waiting_for_user',
        message: `Showed "${name}" under My parts. The user has to choose ${visibility} there; nothing is uploaded until they do.`,
      }
    },

    listParts(query) {
      const search = query?.search?.toLowerCase()
      return listCatalogParts()
        .map((item) => getEffectiveManifestCatalog().get(item.id))
        .filter((m): m is PartManifest => !!m)
        .filter((m) => !query?.category || m.category === query.category)
        .filter((m) => !search || `${m.id} ${m.name}`.toLowerCase().includes(search))
        .map((m) => ({ id: m.id, name: m.name, category: m.category, fidelity: m.fidelity }))
    },
    getPartDatasheet(partId) {
      const manifest = getEffectiveManifestCatalog().get(partId) ?? partCatalog.get(partId)
      return manifest ? toDatasheet(manifest) : null
    },

    async compile(boardId) {
      return toReport(boardId, await compiler.compileBoard(platform, boardId))
    },
    lastCompileReport(boardId) {
      const last = compiler.getBuildState(boardId).lastResult
      return last ? toReport(boardId, last) : null
    },

    async start() {
      await sim.startOrResume(platform)
      return status()
    },
    pause() {
      sim.pause()
      return status()
    },
    async step() {
      await sim.stepOnce(platform)
      return status()
    },
    stop() {
      sim.stop()
      return status()
    },
    setSpeed(speed) {
      sim.setSpeed(speed as SimSpeed)
      return status()
    },
    status,

    readSerial(boardId, { afterId, limit }) {
      const lines = (sim.serialLinesByBoardId[boardId] ?? []).filter(
        (l) => afterId === undefined || l.id > afterId,
      )
      return lines.slice(-limit).map((l) => ({
        id: l.id,
        timeSeconds: Number(l.timeNs) / 1e9,
        text: l.text,
      }))
    },
    // A real board's serial (ADR-085): only while the user has the port open in the monitor.
    readRealSerial({ afterId, limit }) {
      const hw = useHardwareStore()
      if (hw.realStatus !== 'open' || !hw.realPort) {
        return { open: false, port: null, baud: null, lines: [] }
      }
      const lines = hw.realLines
        .filter((l) => afterId === undefined || l.id > afterId)
        .slice(-limit)
        .map((l) => ({ id: l.id, timeSeconds: Number(l.timeNs) / 1e9, text: l.text }))
      return { open: true, port: hw.realPort, baud: hw.realBaud, lines }
    },
    // Pi shells share the board's serial buffer for now (ADR-056 known gap).
    readTerminal(partId, { limit }) {
      return (sim.serialLinesByBoardId[partId] ?? []).slice(-limit).map((l) => l.text)
    },
    readPins(partId) {
      const all = sim.livePinReadingsByPartId
      if (!partId) return JSON.parse(JSON.stringify(all))
      return partId in all ? { [partId]: JSON.parse(JSON.stringify(all[partId])) } : {}
    },
    mqttMessages({ topic, limit }) {
      const state = network.state
      return (state?.topics ?? [])
        .filter((t) => !topic || t.topic === topic)
        .slice(-limit)
        .map((t) => ({ topic: t.topic, payload: t.payload, timeSeconds: Number(t.atNs) / 1e9 }))
    },
    sensorValues() {
      const out: { partId: string; name: string; values: Record<string, number> }[] = []
      for (const part of projectStore.project.parts) {
        const telemetry = sim.getSensorTelemetry(part)
        if (!telemetry) continue
        const { temperatureC, humidityPct, lightLux, soilMoisturePct, gasPpm } =
          telemetry.environmentHere
        out.push({
          partId: part.id,
          name: part.name,
          values: { temperatureC, humidityPct, lightLux, soilMoisturePct, gasPpm },
        })
      }
      return out
    },
    cameraSources() {
      const catalog = getEffectiveManifestCatalog()
      return projectStore.project.parts
        .filter((p) => (catalog.get(p.partId) ?? partCatalog.get(p.partId))?.camera)
        .map((p) => {
          const source = cameraPictureSource(p.properties)
          return {
            partId: p.id,
            name: p.name,
            source,
            deterministic: isDeterministicPictureSource(source),
          }
        })
    },
    waterValues() {
      const water = sim.waterState
      if (!water) return undefined
      const kinds = new Map(
        waterItems(projectStore.project.environment.water).map((i) => [i.id, i.kind]),
      )
      return {
        items: Object.fromEntries(
          Object.entries(water.items).map(([id, s]) => {
            const kind = kinds.get(id)
            if (kind === 'pot') return [id, { soilMoisturePct: s.soilMoisturePct }]
            if (kind === 'tap') return [id, { open: s.open ? 1 : 0 }]
            return [id, { litres: s.litres, ntu: s.ntu, saltPpt: s.saltPpt }]
          }),
        ),
        hoses: { ...water.hoses },
      }
    },
    fireValues() {
      const fire = sim.fireState
      if (!fire) return undefined
      return {
        items: Object.fromEntries(
          Object.entries(fire.items).map(([id, s]) => [
            id,
            { burning: s.burning ? 1 : 0, level: s.level, heat: s.heat, burnt: s.burnt ? 1 : 0 },
          ]),
        ),
        smoke: { ceilingPpm: fire.ceilingPpm, tablePpm: fire.tablePpm },
      }
    },
    async screenshot() {
      const blob = await captureViewportThumbnail()
      if (!blob) throw new Error('The 3D view is not open, so there is nothing to capture.')
      return { mimeType: blob.type || 'image/png', base64: await blobToBase64(blob) }
    },

    async triggerEvent(event: WorldEventInput) {
      switch (event.kind) {
        case 'press_button':
          return sim.setButtonPressed(event.partId, event.pressed)
        case 'set_potentiometer':
          return turnPotentiometer(event.partId, event.ratio, event.screw)
        case 'set_control': {
          const ok = await sim.setControl(event.partId, event.control, event.value, event.holdMs)
          if (!ok) throw new CommandError(controlErrorText(event.partId, event.control))
          return
        }
        case 'fire':
          if (!(await sim.fireAction(event.itemId, { kind: event.action }))) {
            throw new CommandError(
              `"${event.action}" does not work on "${event.itemId}" now. Burnt things stay burnt, at most ${MAX_BURNING} things burn at once, and more smoke needs a burning fire.`,
            )
          }
          return
        case 'water':
          if (!(await sim.waterAction(event.itemId, event.action))) {
            throw new CommandError(
              `"${event.action.kind}" does not work on "${event.itemId}". Dirt and salt need a tank with water in it.`,
            )
          }
          return
        case 'router_power':
          await sim.setRouterEnabled(event.routerId, event.enabled)
          return
        case 'cut_wifi_link':
          await sim.setStationLinkCut(event.boardId, event.cut)
          return
        case 'send_serial':
          await sim.sendSerial(event.boardId, event.text)
          return
      }
    },
    checkCircuit() {
      const { project } = projectStore
      return evaluateCircuitErc(project.parts, project.wires).problems.map((p) => ({
        severity: p.severity,
        message: p.message,
        partIds: p.partInstanceId ? [p.partInstanceId] : [],
      }))
    },
  }
}
