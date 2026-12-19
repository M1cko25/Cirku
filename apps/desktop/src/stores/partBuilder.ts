import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'
import { createDefaultBehaviourRegistry, partCatalog } from '@cirku/parts'
import {
  buildSourceMd,
  checkCustomPartDraft,
  customPartMetaSchema,
  type CustomPartBehaviour,
  type CustomPartPackage,
  STARTER_BEHAVIOUR_SCRIPT,
  type ScriptCheckState,
} from '@cirku/parts/custom'
import { partManifestSchema } from '@cirku/parts/sdk'
import { createDefaultSpecFeature, type SpecFeature, type SpecFeatureKind } from '@cirku/parts/spec'
import {
  buildPartSpecInWorker,
  countGlbTriangles,
  injectPinNodes,
  readPinNodes,
  runModelImportInWorker,
} from '@cirku/scene'
import type { Platform } from '@cirku/ui'
import { describeSandboxPass, testBehaviourScript } from '@/services/behaviourSandbox'
import {
  behaviourDefaultProperties,
  draftFromPackage,
  draftFromSpecFile,
  draftManifest,
  draftToCheckInput,
  finalPartId,
  guessPinDefaults,
  newDraftBase,
  renamePinInSpec,
  syncPinsWithSpec,
} from '@/services/partBuilderService'
import { getCatalogPart } from '@/services/partsCatalog'
import { useCustomPartsStore } from '@/stores/customParts'
import type { BuilderPinRow, PartBuilderDraft, PartBuilderStart } from '@/types/customParts'

const behaviourPartIds = new Set(createDefaultBehaviourRegistry().listPartIds())

/** Library parts that a custom part can be "based on" (boards that compile + parts with a behaviour). */
export const BASED_ON_PART_IDS: readonly string[] = [...partCatalog.values()]
  .filter(
    (m) => behaviourPartIds.has(m.id) || ['uno', 'nano', 'pro_mini', 'mega2560'].includes(m.id),
  )
  .map((m) => m.id)
  .sort()

/** Full-window Part Builder state (World and Custom Parts v1, section E). */
export const usePartBuilderStore = defineStore('partBuilder', () => {
  const customParts = useCustomPartsStore()

  const isOpen = ref(false)
  const draft = ref<PartBuilderDraft | null>(null)
  const previewGlb = shallowRef<Uint8Array | null>(null)
  const specTriangles = ref(0)
  const buildError = ref<string | null>(null)
  const isBuilding = ref(false)
  const isPreparingModel = ref(false)
  const scriptCheck = ref<ScriptCheckState>({ status: 'none' })
  const selectedPinId = ref<string | null>(null)
  /** "Bring a model": the pin the next click on the model places. */
  const placingPinId = ref<string | null>(null)
  const isSaving = ref(false)
  const saveError = ref<string | null>(null)
  const notice = ref<string | null>(null)

  let buildToken = 0
  let buildTimer: ReturnType<typeof setTimeout> | null = null
  let scriptTimer: ReturnType<typeof setTimeout> | null = null

  const triangleCount = computed(() =>
    draft.value?.modelSource === 'glb' ? draft.value.userGlbTriangles : specTriangles.value,
  )

  const checklist = computed<string[]>(() => {
    if (!draft.value) return []
    return checkCustomPartDraft(draftToCheckInput(draft.value, triangleCount.value), {
      library: partCatalog,
      behaviourPartIds,
      script: scriptCheck.value,
    })
  })

  const canSave = computed(
    () => !!draft.value && checklist.value.length === 0 && !isSaving.value && !isBuilding.value,
  )

  function nowIso() {
    return new Date().toISOString()
  }

  function reset() {
    draft.value = null
    previewGlb.value = null
    specTriangles.value = 0
    buildError.value = null
    scriptCheck.value = { status: 'none' }
    selectedPinId.value = null
    placingPinId.value = null
    saveError.value = null
    notice.value = null
  }

  async function loadLibraryModel(partId: string): Promise<Uint8Array | null> {
    const url = getCatalogPart(partId)?.modelUrl
    if (!url) return null
    const res = await fetch(url)
    if (!res.ok) return null
    return new Uint8Array(await res.arrayBuffer())
  }

  /** Open the builder. Returns an error message when the start source can't be used. */
  async function open(start: PartBuilderStart): Promise<string | null> {
    reset()
    const now = nowIso()
    switch (start.kind) {
      case 'blank':
        draft.value = newDraftBase(now)
        break
      case 'edit': {
        const rec = customParts.get(start.partId)
        if (!rec) return 'That custom part is not available.'
        draft.value = draftFromPackage(rec.pkg, { editing: true, now })
        break
      }
      case 'package':
        draft.value = draftFromPackage(start.pkg, { editing: false, now })
        notice.value = 'Imported from a .cirkupart file. Check it, then Save to keep it on this PC.'
        break
      case 'specFile': {
        const r = draftFromSpecFile(start.raw, partCatalog, now)
        if (!r.ok) return r.error
        draft.value = r.draft
        notice.value = `Opened ${start.fileName}. Check the pins and the preview before saving.`
        break
      }
      case 'existing': {
        const base = partCatalog.get(start.partId)
        if (!base) return 'That library part is not available.'
        const d = newDraftBase(now)
        d.name = `My ${base.name}`
        d.category = base.category
        d.description = `Based on ${base.name}.`
        d.behaviour = BASED_ON_PART_IDS.includes(base.id)
          ? { kind: 'based_on', partId: base.id }
          : { kind: 'none' }
        d.properties = { ...(base.properties ?? {}) }
        d.modelSource = 'glb'
        isPreparingModel.value = true
        try {
          const glb = await loadLibraryModel(base.id)
          const placed = glb ? await readPinNodes(glb) : []
          const posById = new Map(placed.map((p) => [p.id, p.position]))
          d.userGlb = glb
          d.userGlbName = `${base.id}.glb`
          d.userGlbTriangles = glb ? await countGlbTriangles(glb) : 0
          d.pins = base.pins.map((p) => {
            const pos = posById.get(p.id)
            return {
              id: p.id,
              label: p.label,
              type: p.type,
              voltage: p.voltage,
              position3d: pos ? [pos[0], pos[1], pos[2]] : undefined,
            }
          })
        } finally {
          isPreparingModel.value = false
        }
        draft.value = d
        break
      }
    }
    isOpen.value = true
    refreshPreview(true)
    scheduleScriptCheck(0)
    return null
  }

  function close() {
    isOpen.value = false
    reset()
  }

  function refreshPreview(immediate = false) {
    const d = draft.value
    if (!d) return
    if (d.modelSource === 'glb') {
      previewGlb.value = d.userGlb
      buildError.value = null
      return
    }
    if (buildTimer) clearTimeout(buildTimer)
    const run = () => {
      const current = draft.value
      if (!current || current.modelSource !== 'spec') return
      const token = ++buildToken
      isBuilding.value = true
      void buildPartSpecInWorker(current.spec)
        .then(({ glbBytes, geometry }) => {
          if (token !== buildToken || !draft.value) return
          previewGlb.value = glbBytes
          specTriangles.value = geometry.triangleCount
          buildError.value = null
          derivedPinSync = true
          draft.value.pins = syncPinsWithSpec(draft.value.pins, geometry.pins)
          void Promise.resolve().then(() => {
            derivedPinSync = false
          })
        })
        .catch((err: unknown) => {
          if (token !== buildToken) return
          buildError.value = err instanceof Error ? err.message : String(err)
        })
        .finally(() => {
          if (token === buildToken) isBuilding.value = false
        })
    }
    if (immediate) run()
    else buildTimer = setTimeout(run, 150)
  }

  function scheduleScriptCheck(delayMs = 400) {
    const d = draft.value
    if (scriptTimer) clearTimeout(scriptTimer)
    if (!d || d.behaviour.kind !== 'script' || d.behaviourScript === null) {
      scriptCheck.value = { status: 'none' }
      return
    }
    scriptCheck.value = { status: 'running' }
    scriptTimer = setTimeout(() => {
      const current = draft.value
      if (!current) return
      if (!current.behaviourScript) {
        scriptCheck.value = { status: 'failed', message: 'the script is empty' }
        return
      }
      const script = current.behaviourScript
      const pins = current.pins.map((p) => p.id)
      void testBehaviourScript(script, pins).then((r) => {
        if (draft.value?.behaviourScript !== script) return
        scriptCheck.value = r.ok
          ? { status: 'passed', summary: r.summary }
          : { status: 'failed', message: r.message }
      })
    }, delayMs)
  }

  // Rebuild the preview when the spec changes; re-test the script when pins change.
  watch(
    () => (draft.value?.modelSource === 'spec' ? JSON.stringify(draft.value.spec) : null),
    (next, prev) => {
      if (next !== null && prev !== undefined) refreshPreview()
    },
  )
  watch(
    () => draft.value?.pins.map((p) => p.id).join('|'),
    () => scheduleScriptCheck(),
  )

  // --- Undo / redo of the spec (Phase 7.13: one scroll or drag gesture = one step) ------------
  const undoStack = ref<string[]>([])
  const redoStack = ref<string[]>([])
  const HISTORY_LIMIT = 100
  let historyDraft: object | null = null
  let gestureDepth = 0
  let gestureBase: string | null = null
  let restoring: string | null = null

  /** The undoable state: the spec (spec models) and the pins table (every model). */
  function specJson(): string | null {
    const d = draft.value
    if (!d) return null
    return JSON.stringify({
      source: d.modelSource,
      spec: d.modelSource === 'spec' ? d.spec : null,
      pins: d.pins,
    })
  }

  /** Set while the preview rewrites the pins from the built geometry: not a user edit. */
  let derivedPinSync = false

  function pushUndo(snapshot: string) {
    undoStack.value.push(snapshot)
    if (undoStack.value.length > HISTORY_LIMIT) undoStack.value.shift()
    redoStack.value = []
  }

  watch(specJson, (next, prev) => {
    if (draft.value !== historyDraft) {
      // A different draft was opened: start a fresh history.
      historyDraft = draft.value
      undoStack.value = []
      redoStack.value = []
      gestureBase = null
      return
    }
    if (next === null || prev === null || prev === undefined) return
    if (derivedPinSync) return
    if (JSON.parse(next).source !== JSON.parse(prev).source) {
      // Switching between the spec and an own model swaps bytes we do not snapshot: start over.
      undoStack.value = []
      redoStack.value = []
      gestureBase = null
      return
    }
    if (restoring !== null && next === restoring) {
      restoring = null
      return
    }
    if (gestureDepth > 0) {
      gestureBase ??= prev
      return
    }
    pushUndo(prev)
  })

  /** Everything changed until `endGesture` becomes one undo step. */
  function beginGesture() {
    if (gestureDepth === 0) gestureBase = null
    gestureDepth++
  }

  function endGesture() {
    if (gestureDepth === 0) return
    gestureDepth--
    if (gestureDepth > 0) return
    const base = gestureBase
    gestureBase = null
    // The spec watcher runs after the last change; wait for it before comparing.
    void Promise.resolve().then(() => {
      if (base !== null && base !== specJson()) pushUndo(base)
    })
  }

  function restoreSpec(snapshot: string) {
    const d = draft.value
    if (!d) return
    restoring = snapshot
    const parsed = JSON.parse(snapshot) as { spec: typeof d.spec | null; pins: typeof d.pins }
    if (parsed.spec) d.spec = parsed.spec
    d.pins = parsed.pins
  }

  function undo(): boolean {
    const current = specJson()
    const prev = undoStack.value.pop()
    if (current === null || prev === undefined) return false
    redoStack.value.push(current)
    restoreSpec(prev)
    return true
  }

  function redo(): boolean {
    const current = specJson()
    const next = redoStack.value.pop()
    if (current === null || next === undefined) return false
    undoStack.value.push(current)
    restoreSpec(next)
    return true
  }

  const canUndo = computed(() => undoStack.value.length > 0)
  const canRedo = computed(() => redoStack.value.length > 0)

  // --- Form actions -------------------------------------------------------------------------

  function setModelSource(source: 'spec' | 'glb') {
    const d = draft.value
    if (!d || d.modelSource === source) return
    d.modelSource = source
    placingPinId.value = null
    if (source === 'glb') {
      d.pins = d.pins.map((p) => ({ ...p, position3d: d.userGlb ? p.position3d : undefined }))
    }
    refreshPreview(true)
  }

  function addFeature(kind: SpecFeatureKind) {
    const d = draft.value
    if (!d) return
    const used = new Set(d.spec.features.map((f) => f.id))
    const prefix = kind === 'screw_terminal' ? 'terminal' : kind === 'dc_jack' ? 'jack' : kind
    let n = 1
    while (used.has(`${prefix}${n}`)) n++
    d.spec.features.push(createDefaultSpecFeature(kind, `${prefix}${n}`))
  }

  function updateFeature(index: number, patch: Partial<SpecFeature>) {
    const d = draft.value
    const f = d?.spec.features[index]
    if (!d || !f) return
    d.spec.features[index] = { ...f, ...patch } as SpecFeature
  }

  function removeFeature(index: number) {
    draft.value?.spec.features.splice(index, 1)
  }

  function updatePin(index: number, patch: Partial<BuilderPinRow>) {
    const d = draft.value
    const row = d?.pins[index]
    if (!d || !row) return
    if (patch.id !== undefined && patch.id !== row.id) {
      const newId = patch.id.trim()
      if (!newId) return
      if (d.modelSource === 'spec') {
        const spec = renamePinInSpec(d.spec, row.id, newId)
        if (spec) d.spec = spec
      }
      if (selectedPinId.value === row.id) selectedPinId.value = newId
      if (placingPinId.value === row.id) placingPinId.value = newId
      patch = { ...patch, id: newId }
    }
    d.pins[index] = { ...row, ...patch }
  }

  function addPin() {
    const d = draft.value
    if (!d) return
    const used = new Set(d.pins.map((p) => p.id))
    let n = d.pins.length + 1
    while (used.has(`P${n}`)) n++
    const id = `P${n}`
    d.pins.push({ id, label: id, ...guessPinDefaults(id) })
    if (d.modelSource === 'glb') placingPinId.value = id
  }

  function removePin(index: number) {
    const d = draft.value
    const row = d?.pins[index]
    if (!d || !row) return
    d.pins.splice(index, 1)
    if (selectedPinId.value === row.id) selectedPinId.value = null
    if (placingPinId.value === row.id) placingPinId.value = null
  }

  function startPlacingPin(pinId: string | null) {
    placingPinId.value = pinId
    selectedPinId.value = pinId
  }

  /** Click on the user model while placing: drop the pin there, then move to the next unplaced pin. */
  function placePinAt(point: [number, number, number]) {
    const d = draft.value
    const id = placingPinId.value
    if (!d || !id) return
    const idx = d.pins.findIndex((p) => p.id === id)
    if (idx < 0) return
    d.pins[idx] = { ...d.pins[idx]!, position3d: point }
    const next =
      d.pins.find((p, i) => i > idx && !p.position3d) ?? d.pins.find((p) => !p.position3d)
    placingPinId.value = next ? next.id : null
    selectedPinId.value = next ? next.id : id
  }

  function setBehaviour(behaviour: CustomPartBehaviour) {
    const d = draft.value
    if (!d) return
    d.behaviour = behaviour
    d.properties = behaviourDefaultProperties(behaviour, partCatalog)
    // "Script" is always offered: start from the starter when there is none yet.
    if (behaviour.kind === 'script' && !d.behaviourScript)
      d.behaviourScript = STARTER_BEHAVIOUR_SCRIPT
    scheduleScriptCheck(0)
  }

  function setBehaviourScript(script: string) {
    const d = draft.value
    if (!d) return
    d.behaviourScript = script
    scheduleScriptCheck()
  }

  /** The Test button: run the sandbox test now. */
  function testScriptNow() {
    scheduleScriptCheck(0)
  }

  /** One line for the result under the box ("Passed: drives OUT, reads SIG"). */
  const scriptResultLine = computed(() => {
    const c = scriptCheck.value
    if (c.status === 'running') return 'Testing the script in the sandbox…'
    if (c.status === 'passed') return describeSandboxPass(c.summary)
    if (c.status === 'failed') return c.message
    return ''
  })

  /** "Use my own .glb": normalise it in the import worker, then open pin placement. */
  async function useOwnGlb(bytes: Uint8Array, fileName: string): Promise<string | null> {
    const d = draft.value
    if (!d) return null
    isPreparingModel.value = true
    try {
      const result = await runModelImportInWorker({ fileName, bytes, compress: true })
      if (!draft.value) return null
      const placed = await readPinNodes(result.glbBytes).catch(() => [])
      const posById = new Map(placed.map((p) => [p.id, p.position]))
      d.userGlb = result.glbBytes
      d.userGlbName = fileName
      d.userGlbTriangles = result.triangleCount
      d.modelSource = 'glb'
      d.pins = d.pins.map((p) => {
        const pos = posById.get(p.id)
        return { ...p, position3d: pos ? [pos[0], pos[1], pos[2]] : undefined }
      })
      refreshPreview(true)
      placingPinId.value = d.pins.find((p) => !p.position3d)?.id ?? null
      return null
    } catch (err) {
      return `Could not use this model: ${err instanceof Error ? err.message : String(err)}`
    } finally {
      isPreparingModel.value = false
    }
  }

  async function save(platform: Platform, thumbnailPng: Uint8Array | null): Promise<boolean> {
    const d = draft.value
    if (!d || !canSave.value) return false
    isSaving.value = true
    saveError.value = null
    try {
      const id = finalPartId(d)
      const manifest = partManifestSchema.parse({ ...draftManifest(d), id })
      const modelGlb =
        d.modelSource === 'spec'
          ? (await buildPartSpecInWorker(d.spec)).glbBytes
          : await injectPinNodes(
              d.userGlb!,
              d.pins.map((p) => ({ id: p.id, position: p.position3d! })),
            )
      const now = nowIso()
      const pkg: CustomPartPackage = {
        manifest,
        spec: d.modelSource === 'spec' ? JSON.parse(JSON.stringify(d.spec)) : null,
        meta: customPartMetaSchema.parse({
          origin: d.origin,
          verified: d.verified,
          modelSource: d.modelSource,
          behaviour: d.behaviour,
          createdAt: d.createdAt,
          updatedAt: now,
          madeBy: d.madeBy || undefined,
        }),
        modelGlb,
        thumbnailPng,
        behaviourScript: d.behaviourScript,
        sourceMd: buildSourceMd({
          name: manifest.name,
          datasheet: d.datasheet,
          madeBy: d.madeBy || (d.origin === 'ai' ? 'AI' : 'Cirku Part Builder'),
          date: now.slice(0, 10),
        }),
      }
      const ok = await customParts.save(platform, pkg)
      if (!ok) {
        saveError.value = customParts.lastError
        return false
      }
      close()
      return true
    } catch (err) {
      saveError.value = `Could not save the part: ${err instanceof Error ? err.message : String(err)}`
      return false
    } finally {
      isSaving.value = false
    }
  }

  return {
    isOpen,
    draft,
    previewGlb,
    triangleCount,
    buildError,
    isBuilding,
    isPreparingModel,
    scriptCheck,
    selectedPinId,
    placingPinId,
    isSaving,
    saveError,
    notice,
    checklist,
    canSave,
    open,
    close,
    setModelSource,
    addFeature,
    updateFeature,
    removeFeature,
    updatePin,
    addPin,
    removePin,
    startPlacingPin,
    placePinAt,
    setBehaviour,
    setBehaviourScript,
    testScriptNow,
    scriptResultLine,
    useOwnGlb,
    save,
    beginGesture,
    endGesture,
    undo,
    redo,
    canUndo,
    canRedo,
  }
})
