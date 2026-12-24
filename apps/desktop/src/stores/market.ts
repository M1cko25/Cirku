import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { Platform } from '@cirku/ui'
import type { Json } from '@cirku/supabase-client'
import { parseProject, serializeProject, type ProjectDocument } from '@cirku/project-format'
import { makeCustomPartId, readCirkuPart, writeCirkuPart } from '@cirku/parts/custom'
import {
  getFile,
  getItem,
  getMe,
  isOlder,
  listItems,
  listLibrary,
  listMine,
  marketError,
  saveProfile,
  saveSubmission,
  takeDown,
  type LibraryItem,
  type MarketItem,
  type MarketMe,
} from '@/services/market/api'
import { MARKET_ON, marketUrl } from '@/services/market/config'
import {
  availablePieces,
  circuitContent,
  codeContent,
  codeSources,
  kindOf,
  piecesText,
  takePieces,
  worldContent,
  worldTexts,
  type MarketKind,
  type PieceChoice,
} from '@/services/market/pieces'
import { blankSecrets, findSecrets } from '@/services/market/secrets'
import { asLocalCopy } from '@/services/cloud/cloudProjectsService'
import { getSupabase, getSupabaseEnv } from '@/services/cloud/supabaseService'
import { randomSuffix } from '@/services/partBuilderService'
import { getCatalogPart } from '@/services/partsCatalog'
import { matchingTemplate } from '@/services/market/templates'
import { selectionCentre } from '@/services/selectionLayout'
import { captureViewportThumbnail } from '@/services/viewportCapture'
import { useAuthStore } from '@/stores/auth'
import { useCompilerStore } from '@/stores/compiler'
import { useCustomPartsStore } from '@/stores/customParts'
import { useEditorStore } from '@/stores/editor'
import { useProjectFilesStore } from '@/stores/projectFiles'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import { useToastsStore } from '@/stores/toasts'

const PAGE = 24

/** The Market panel, "Publish to marketplace" and adding items to a project (Marketplace v1, B). */
export const useMarketStore = defineStore('market', () => {
  const auth = useAuthStore()
  const customParts = useCustomPartsStore()
  const editor = useEditorStore()
  const files = useProjectFilesStore()
  const project = useProjectStore()
  const sim = useSimulationStore()
  const toasts = useToastsStore()

  const available = computed(() => MARKET_ON && auth.status !== 'unavailable')
  const userId = computed(() => auth.user?.id ?? null)

  // ---- Browse and My library ----
  const tab = ref<'browse' | 'library'>('browse')
  const kind = ref<MarketKind | null>(null)
  const search = ref('')
  const items = shallowRef<MarketItem[]>([])
  const library = shallowRef<LibraryItem[]>([])
  const more = ref(false)
  const loading = ref(false)
  const error = ref<string | null>(null)
  /** The item being fetched, so its button can say so. */
  const busyId = ref<string | null>(null)
  let turn = 0

  const inLibrary = computed(() => new Set(library.value.map((i) => i.id)))

  async function loadLibrary(platform: Platform) {
    const client = getSupabase(platform)
    library.value = client && userId.value ? await listLibrary(client, userId.value) : []
  }

  async function refresh(platform: Platform, count = PAGE) {
    const client = getSupabase(platform)
    if (!client) return
    const mine = ++turn
    loading.value = true
    error.value = null
    try {
      const [found] = await Promise.all([
        listItems(client, userId.value, { kind: kind.value, search: search.value, count }),
        loadLibrary(platform),
      ])
      if (mine !== turn) return
      items.value = found
      more.value = found.length === count
    } catch (err) {
      if (mine === turn) error.value = marketError(err).message
    } finally {
      if (mine === turn) loading.value = false
    }
  }
  const loadMore = (platform: Platform) => refresh(platform, items.value.length + PAGE)

  const pictureUrl = (path: string | undefined) =>
    path
      ? `${getSupabaseEnv()?.url.replace(/\/$/, '')}/storage/v1/object/public/market-pictures/${path}`
      : null

  // ---- Getting an item ----
  const adding = shallowRef<{ kind: MarketKind; title: string; doc: ProjectDocument } | null>(null)

  /** Get, Open, Add, Place or Update in the panel, and `cirku://market/<id>` from the website. */
  async function get(platform: Platform, id: string): Promise<void> {
    if (busyId.value) return
    if (!auth.isSignedIn) {
      auth.openSignIn(() => void get(platform, id))
      return
    }
    const client = getSupabase(platform)
    if (!client) return
    busyId.value = id
    try {
      const item = await getItem(client, userId.value, id)
      if (item && isOlder(await platform.appVersion(), item.minAppVersion)) {
        toasts.show(`"${item.title}" needs Cirku ${item.minAppVersion} or newer.`, 'error', 8000)
        return
      }
      const got = await getFile(client, id)
      if (got.kind === 'part') await keepPart(platform, got.bytes)
      else await openItem(platform, got.kind, got.title, new TextDecoder().decode(got.bytes))
      await loadLibrary(platform)
    } catch (err) {
      toasts.show(marketError(err).message, 'error', 8000)
    } finally {
      busyId.value = null
    }
  }

  async function keepPart(platform: Platform, bytes: Uint8Array) {
    const read = readCirkuPart(bytes)
    if (!read.ok) throw new Error(`This part could not be read: ${read.error}`)
    let pkg = read.pkg
    const own = customParts.get(pkg.manifest.id)
    const same = own && sameBytes(writeCirkuPart(own.pkg), bytes)
    if (own?.source === 'local' && !same) {
      // The one on this computer may hold the user's own changes, so both are kept.
      const id = makeCustomPartId(pkg.manifest.name, randomSuffix())
      pkg = { ...pkg, manifest: { ...pkg.manifest, id } }
    }
    if (!(same && own?.source === 'local') && !(await customParts.save(platform, pkg)))
      throw new Error(customParts.lastError ?? 'The part could not be saved.')
    if (project.readOnly || sim.isEditingLocked) {
      toasts.show(`"${pkg.manifest.name}" is in My parts now.`, 'success')
    } else {
      editor.requestQuickPlace(pkg.manifest.id)
      toasts.show(`"${pkg.manifest.name}" is in My parts and on the table.`, 'success')
    }
  }

  async function openItem(platform: Platform, itemKind: MarketKind, title: string, text: string) {
    const parsed = parseProject(text)
    if (!parsed.ok) throw new Error(`This item could not be opened: ${parsed.error}`)
    // Never take over someone else's internet settings.
    const doc = parsed.project
    delete doc.realNetwork
    if (itemKind === 'setup' || project.readOnly || project.parts.length === 0) {
      await openAsNew(platform, title, doc)
    } else {
      adding.value = { kind: itemKind, title, doc }
    }
  }

  async function openAsNew(platform: Platform, title: string, doc: ProjectDocument) {
    if (await files.openUnsavedDocument(platform, asLocalCopy(doc, title))) adding.value = null
  }

  /** Puts the waiting circuit, world or code into the open project, as one undo step. */
  function addToProject(boards: Readonly<Record<string, string>> = {}) {
    const item = adding.value
    if (!item || sim.isEditingLocked) return
    customParts.registerEmbedded(item.doc)
    const target = project.project
    const compiler = useCompilerStore()
    const content =
      item.kind === 'world'
        ? worldContent(item.doc)
        : item.kind === 'code'
          ? codeContent(target, item.doc, boards, (id) => compiler.getSketchFilePath({ id }))
          : circuitContent(target, item.doc)
    const out = project.run<{ partIds: string[] }>('add_content', content)
    if (out?.partIds.length) {
      editor.setPartSelection(out.partIds)
      const centre = selectionCentre(content.parts ?? [])
      if (centre) editor.requestCameraFocus(centre, 0.9)
    }
    adding.value = null
    toasts.show(`Added "${item.title}". Undo takes it out again.`, 'success')
  }

  // ---- Publishing ----
  type Origin = 'own' | 'allowed'
  const publishOpen = ref(false)
  /** A custom part published by itself; null = the open project. */
  const publishPart = ref<string | null>(null)
  const choice = ref<PieceChoice>({ circuit: false, code: false, world: false, dashboard: false })
  const blanked = ref<string[]>([])
  const origins = ref<Record<string, Origin>>({})
  const me = shallowRef<MarketMe | null>(null)
  const mine = shallowRef<MarketItem[]>([])
  const updateOf = ref<string | null>(null)
  const name = ref('')
  const publishing = ref(false)
  const publishError = ref<string | null>(null)
  const picture = shallowRef<Blob | null>(null)
  const source = shallowRef<ProjectDocument | null>(null)
  const template = ref<string | null>(null)

  const pieces = computed(() =>
    source.value ? { can: availablePieces(source.value), text: piecesText(source.value) } : null,
  )
  const publishKind = computed<MarketKind | null>(() =>
    publishPart.value ? 'part' : kindOf(choice.value),
  )
  /** What would be uploaded, before blanking. */
  const chosen = computed(() =>
    source.value && publishKind.value && publishKind.value !== 'part'
      ? customParts.withEmbeddedParts(
          takePieces(source.value, choice.value, { id: 'publish', now: source.value.updatedAt }),
        )
      : null,
  )
  const secrets = computed(() =>
    chosen.value ? findSecrets(chosen.value).filter((s) => !blanked.value.includes(s.value)) : [],
  )
  const customPartNames = computed(() =>
    (chosen.value?.customParts ?? []).map(
      (p) => customParts.get(p.partId)?.pkg.manifest.name ?? p.partId,
    ),
  )
  /** Everything that someone else may have made. */
  const toDeclare = computed(() => [
    ...(publishPart.value
      ? [{ type: 'part' as const, name: partName(publishPart.value) }]
      : customPartNames.value.map((n) => ({ type: 'part' as const, name: n }))),
    ...(chosen.value?.scene.models ?? []).map((m) => ({ type: 'model' as const, name: m.name })),
  ])
  const declareKey = (d: { type: string; name: string }) => `${d.type}/${d.name}`
  const isTemplate = computed(() => template.value !== null && publishKind.value !== 'part')
  const toFix = computed(
    () =>
      secrets.value.length +
      toDeclare.value.filter((d) => !origins.value[declareKey(d)]).length +
      (isTemplate.value ? 1 : 0),
  )
  const updatable = computed(() => mine.value.filter((i) => i.kind === publishKind.value))
  const updated = computed(() => updatable.value.find((i) => i.id === updateOf.value) ?? null)
  /** A new listing, or one that is not live, needs a free place. */
  const limitReached = computed(
    () =>
      me.value !== null &&
      me.value.placesUsed >= me.value.limit &&
      updated.value?.status !== 'live',
  )
  const live = computed(() => mine.value.filter((i) => i.status === 'live'))

  const partName = (id: string) => customParts.get(id)?.pkg.manifest.name ?? id

  function openPublish(platform: Platform, partId: string | null = null) {
    if (files.readOnlyShare && !partId) return
    if (!auth.isSignedIn) {
      auth.openSignIn(() => openPublish(platform, partId))
      return
    }
    publishPart.value = partId
    source.value = partId ? null : project.project
    template.value = source.value ? matchingTemplate(source.value) : null
    choice.value = source.value
      ? availablePieces(source.value)
      : { circuit: false, code: false, world: false, dashboard: false }
    blanked.value = []
    origins.value = {}
    updateOf.value = null
    name.value = ''
    publishError.value = null
    me.value = null
    mine.value = []
    picture.value = null
    publishOpen.value = true
    void prepare(platform)
  }

  async function prepare(platform: Platform) {
    const client = getSupabase(platform)
    if (!client || !userId.value) return
    try {
      // The window does not cover the canvas picture: it is read from the 3D view itself.
      const png = publishPart.value
        ? customParts.get(publishPart.value)?.pkg.thumbnailPng
        : await coverPicture()
      picture.value =
        png instanceof Uint8Array
          ? new Blob([png as BlobPart], { type: 'image/png' })
          : (png ?? null)
      const [person, own] = await Promise.all([getMe(client), listMine(client, userId.value)])
      me.value = person
      mine.value = own
    } catch (err) {
      publishError.value = marketError(err).message
    }
  }

  async function takeDownListing(platform: Platform, id: string) {
    const client = getSupabase(platform)
    if (!client) return
    publishing.value = true
    publishError.value = null
    try {
      await takeDown(client, id)
      await prepare(platform)
    } catch (err) {
      publishError.value = marketError(err).message
    } finally {
      publishing.value = false
    }
  }

  function buildFile(): { file: Uint8Array; boards: string[]; summary: Json } {
    if (publishPart.value) {
      const pkg = customParts.get(publishPart.value)!.pkg
      return {
        file: writeCirkuPart(pkg),
        boards: pkg.manifest.category === 'boards' ? [pkg.manifest.name] : [],
        summary: { pins: pkg.manifest.pins.length },
      }
    }
    const doc = blankSecrets(chosen.value!, blanked.value)
    const placed = [...new Set(doc.parts.map((p) => p.partId))]
    return {
      file: new TextEncoder().encode(
        serializeProject({ ...doc, id: crypto.randomUUID(), updatedAt: new Date().toISOString() }),
      ),
      boards: placed.flatMap((id) => {
        const part = getCatalogPart(id)
        return part?.category === 'boards' ? [part.name] : []
      }),
      summary: {
        ...(choice.value.circuit && { parts: doc.parts.length, wires: doc.wires.length }),
        ...(choice.value.code && { files: doc.files.length }),
        ...(choice.value.world && { world: worldTexts(doc) }),
        ...(choice.value.dashboard && { dashboard: true }),
        ...(customPartNames.value.length && { customParts: customPartNames.value }),
        ...(choice.value.circuit && { partIds: placed.slice(0, 100) }),
      },
    }
  }

  /** Uploads the copy and opens the website, where the listing is finished. */
  async function publish(platform: Platform) {
    const client = getSupabase(platform)
    if (!client || !userId.value || !me.value || !publishKind.value) return
    if (toFix.value > 0 || limitReached.value) return
    publishing.value = true
    publishError.value = null
    try {
      const built = buildFile()
      if (built.file.byteLength > me.value.fileBytes) {
        const mb = me.value.fileBytes / 1024 / 1024
        publishError.value = `This is too big to share (max ${mb} MB). Large 3D models are the usual reason.`
        return
      }
      if (!me.value.hasProfile) {
        await saveProfile(client, name.value)
        me.value = { ...me.value, hasProfile: true }
      }
      const version = await platform.appVersion()
      const id = await saveSubmission(client, userId.value, {
        listingId: updated.value?.id ?? null,
        kind: publishKind.value,
        title: (publishPart.value ? partName(publishPart.value) : project.project.name).slice(
          0,
          80,
        ),
        ...built,
        picture:
          picture.value && picture.value.size <= me.value.pictureBytes ? picture.value : null,
        declarations: toDeclare.value.map((d) => ({ ...d, origin: origins.value[declareKey(d)]! })),
        minAppVersion: /^\d+\.\d+\.\d+$/.test(version) ? version : null,
      })
      publishOpen.value = false
      await platform.openExternalUrl(marketUrl(`/edit?id=${id}`))
      toasts.show('Uploaded. Finish your listing on the website.', 'success', 8000)
    } catch (err) {
      publishError.value = marketError(err).message
    } finally {
      publishing.value = false
    }
  }

  return {
    available,
    tab,
    kind,
    search,
    items,
    library,
    more,
    loading,
    error,
    busyId,
    inLibrary,
    refresh,
    loadMore,
    pictureUrl,
    adding,
    get,
    openAsNew,
    addToProject,
    codeBoards: computed(() =>
      adding.value?.kind === 'code' ? codeSources(adding.value.doc) : [],
    ),
    publishOpen,
    publishPart,
    publishKind,
    pieces,
    choice,
    secrets,
    blanked,
    customPartNames,
    toDeclare,
    declareKey,
    origins,
    isTemplate,
    template,
    toFix,
    me,
    live,
    updatable,
    updateOf,
    limitReached,
    name,
    publishing,
    publishError,
    partName,
    openPublish,
    takeDownListing,
    publish,
  }
})

/** A cover for the listing page. A busy scene can be too big for the 1 MB limit; then the small one. */
async function coverPicture(): Promise<Blob | null> {
  const large = await captureViewportThumbnail(1280, 800)
  return large && large.size <= 1024 * 1024 ? large : captureViewportThumbnail()
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i])
}
