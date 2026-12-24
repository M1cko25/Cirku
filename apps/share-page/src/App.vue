<script setup lang="ts">
import { computed, onBeforeUnmount, onErrorCaptured, onMounted, ref, shallowRef } from 'vue'
import type { SceneCameraPose } from '@cirku/scene'
import AppLogo from './AppLogo.vue'
import InfoPanel, { type PanelTab } from './InfoPanel.vue'
import RunBar from './RunBar.vue'
import SceneView from './SceneView.vue'
import TopBar from './TopBar.vue'
import { builtInCatalog } from './catalog'
import { isEmbed, receiveProject } from './embed'
import { ensureIsolated } from './isolation'
import { loadAssets } from './load'
import type { Run } from './run'
import {
  deepLink,
  detectOs,
  DOWNLOAD_URL,
  fetchShare,
  MESSAGES,
  slugFromLocation,
  thumbnailUrl,
  type SharePayload,
} from './share'
import {
  buildViewerProject,
  parseSharedDocument,
  type ViewerModel,
  type ViewerProject,
} from './viewModel'
import type { ProjectDocument } from '@cirku/project-format'
import { hasWebGl } from './webgl'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined

const os = detectOs(navigator.userAgent)
const osButtons = [
  { os: 'windows', label: 'Download for Windows' },
  { os: 'macos', label: 'Download for macOS' },
  { os: 'linux', label: 'Download for Linux' },
] as const

type Phase = 'loading' | 'error' | 'ready'
const phase = ref<Phase>('loading')
const errorMessage = ref('')
const progress = ref({ done: 0, total: 0 })
const thumb = ref<string | null>(null)

/** Inside a marketplace page: look only, and that page shows the title and the buttons. */
const embed = isEmbed(location.search) && window.parent !== window

const slug = ref('')
const title = ref('')
const owner = ref('')
const updated = ref('')
const project = ref<ViewerProject | null>(null)
const models = ref<ViewerModel[]>([])
const initialCamera = ref<SceneCameraPose | null>(null)
const webgl = ref(true)
const sceneFailed = ref(false)
const show3d = computed(() => webgl.value && !sceneFailed.value)

// --- running the project (ADR-114) ---
const run = shallowRef<Run | null>(null)
const runBlocked = ref('')
const runNotes = ref<string[]>([])

/** Gets the Run button ready. False when the page is about to reload. */
async function prepareRun(doc: ProjectDocument, share: SharePayload): Promise<boolean> {
  try {
    const { createRun, planRun } = await import('./run')
    const plan = planRun(doc, share.firmware)
    if (!plan.ok) {
      runBlocked.value = plan.reason
      return true
    }
    if (plan.needsIsolation) {
      const isolation = await ensureIsolated()
      if (isolation === 'reloading') return false
      if (isolation === 'unsupported') {
        runBlocked.value = "This browser can't run ESP32, ESP8266 or Raspberry Pi boards."
        return true
      }
    }
    runNotes.value = plan.notes
    run.value = createRun(doc, plan.boards)
  } catch (err) {
    console.error(err)
    runBlocked.value = "Run didn't load. Reload the page to try again."
  }
  return true
}

function onPlay() {
  if (run.value?.state.status === 'idle' && project.value?.boards.length) tab.value = 'serial'
  void run.value?.play()
}

// --- selection and panel ---
const tab = ref<PanelTab>('part')
const selectedPartId = ref<string | null>(null)
const hoveredWireId = ref<string | null>(null)
const pinnedWireId = ref<string | null>(null)
const panelOpen = ref(true)
const selectedPart = computed(
  () => project.value?.parts.find((p) => p.id === selectedPartId.value) ?? null,
)
const highlightedWireIds = computed(() => {
  const id = hoveredWireId.value ?? pinnedWireId.value
  return id ? [id] : []
})

function onSelectPart(id: string | null) {
  selectedPartId.value = id
  // Working a button while the project runs must not cover the Serial tab.
  if (id && !run.value?.isLive()) {
    tab.value = 'part'
    panelOpen.value = true
    if (phone.value && sheet.value === 'peek') sheet.value = 'half'
  }
}

// --- phone layout: the tabs become a bottom sheet ---
const phoneQuery = window.matchMedia('(max-width: 720px)')
const phone = ref(phoneQuery.matches)
const onQuery = () => (phone.value = phoneQuery.matches)
type Sheet = 'peek' | 'half' | 'full'
const sheet = ref<Sheet>('peek')
const SHEET_ORDER: Sheet[] = ['peek', 'half', 'full']
function stepSheet(dir: 1 | -1) {
  const i = SHEET_ORDER.indexOf(sheet.value) + dir
  sheet.value = SHEET_ORDER[Math.min(Math.max(i, 0), SHEET_ORDER.length - 1)]!
}
let dragStartY: number | null = null
function onHandleDown(e: PointerEvent) {
  dragStartY = e.clientY
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function onHandleUp(e: PointerEvent) {
  if (dragStartY === null) return
  const dy = e.clientY - dragStartY
  dragStartY = null
  if (Math.abs(dy) < 8) stepSheet(sheet.value === 'full' ? -1 : 1)
  else stepSheet(dy < 0 ? 1 : -1)
}

function showError(message: string) {
  errorMessage.value = message
  phase.value = 'error'
}

async function start() {
  const s = slugFromLocation(location.pathname, location.search)
  if (!embed) {
    if (!s) return showError(MESSAGES.invalid)
    if (!url || !key) return showError(MESSAGES.notSetUp)
    slug.value = s
  }
  try {
    const share = embed ? await receiveProject() : await fetchShare(url!, key!, s!)
    const doc = parseSharedDocument(share.document)
    if (!doc) return showError(MESSAGES.failed)
    title.value = share.title
    owner.value = share.owner_name
    updated.value = new Date(share.updated_at).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    })
    document.title = `${share.title} · Cirku`
    thumb.value = thumbnailUrl(url ?? '', share.thumbnail_path, share.updated_at)
    const vp = buildViewerProject(doc, builtInCatalog)
    project.value = vp
    initialCamera.value = doc.scene.camera
    webgl.value = hasWebGl()
    if (webgl.value) {
      if (!embed && !(await prepareRun(doc, share))) return
      const out = await loadAssets(vp, url ?? '', share.signed_paths, (done, total) => {
        progress.value = { done, total }
      })
      models.value = out.models
    } else {
      tab.value = vp.boards.length ? 'code' : 'wiring'
    }
    phase.value = 'ready'
  } catch (err) {
    showError(err instanceof Error ? err.message : MESSAGES.failed)
  }
}

// If the 3D view fails to start, say so instead of leaving an empty area; code and wiring still work.
let sceneStarted = false
function onSceneStarted() {
  sceneStarted = true
}
onErrorCaptured((err) => {
  if (phase.value !== 'ready' || !webgl.value || sceneStarted) return
  console.error(err)
  sceneFailed.value = true
  tab.value = project.value?.boards.length ? 'code' : 'wiring'
  return false
})

onMounted(() => {
  phoneQuery.addEventListener('change', onQuery)
  void start()
})
onBeforeUnmount(() => {
  run.value?.stop()
  phoneQuery.removeEventListener('change', onQuery)
})
</script>

<template>
  <!-- Loading: blurred thumbnail + "Loading 3D parts… n / m" -->
  <main v-if="phase === 'loading'" class="loading" aria-live="polite">
    <img v-if="thumb" :src="thumb" alt="" crossorigin="anonymous" class="loading-thumb" />
    <div class="loading-box">
      <AppLogo />
      <p v-if="progress.total === 0">Loading the shared project…</p>
      <template v-else>
        <p>Loading 3D parts… {{ progress.done }} / {{ progress.total }}</p>
        <progress :max="progress.total" :value="progress.done" />
      </template>
    </div>
  </main>

  <!-- Error: the old landing-page messages plus Download Cirku -->
  <main v-else-if="phase === 'error'" class="card" aria-live="polite">
    <AppLogo />
    <h1>{{ embed ? "The 3D view didn't open" : 'Link not available' }}</h1>
    <p class="muted">{{ errorMessage }}</p>
    <footer v-if="!embed" class="download">
      <p class="muted">Don't have Cirku yet? It's a free 3D IoT simulator for your desktop.</p>
      <div class="buttons">
        <a
          v-for="b in osButtons"
          :key="b.os"
          :class="['button', { 'primary-outline': os === b.os }]"
          :href="DOWNLOAD_URL"
          >{{ b.label }}</a
        >
      </div>
    </footer>
  </main>

  <div v-else-if="project && initialCamera" class="viewer" :class="{ phone, embed }">
    <TopBar
      v-if="!embed"
      :title="title"
      :owner="owner"
      :updated="updated"
      :deep-link="deepLink(slug)"
      :phone="phone"
      :os="os"
    />
    <div class="body">
      <div class="stage">
        <SceneView
          v-if="show3d"
          :project="project"
          :initial-camera="initialCamera"
          :models="models"
          :selected-part-id="selectedPartId"
          :highlighted-wire-ids="highlightedWireIds"
          :phone="phone"
          :run="run"
          @select-part="onSelectPart"
          @vue:mounted="onSceneStarted"
        />
        <div v-else class="no3d">
          <img
            v-if="thumb"
            :src="thumb"
            alt="Preview of the project"
            crossorigin="anonymous"
            class="no3d-thumb"
          />
          <p class="note">
            {{ webgl ? "The 3D view didn't start." : "Your browser can't show 3D." }}
            You can still read the code and wiring.
          </p>
        </div>
        <RunBar
          v-if="show3d && !embed"
          :run="run"
          :blocked="runBlocked"
          :notes="runNotes"
          @play="onPlay"
        />
        <button
          v-if="!phone"
          type="button"
          class="button small panel-toggle"
          :aria-expanded="panelOpen"
          @click="panelOpen = !panelOpen"
        >
          {{ panelOpen ? 'Hide panel' : 'Show panel' }}
        </button>
      </div>

      <aside
        v-show="phone || panelOpen || !show3d"
        class="side"
        :class="phone ? `sheet sheet-${sheet}` : ''"
      >
        <template v-if="phone">
          <button
            type="button"
            class="handle"
            aria-label="Drag to open or close the panel"
            @pointerdown="onHandleDown"
            @pointerup="onHandleUp"
          >
            <span />
          </button>
          <p v-if="!embed" class="phone-note">
            {{ run ? 'Press Run to try it here. ' : '' }}To change it, open this link in Cirku on a
            computer.
          </p>
        </template>
        <InfoPanel
          v-model:tab="tab"
          :project="project"
          :selected-part="selectedPart"
          :no3d="!show3d"
          :pinned-wire-id="pinnedWireId"
          :run="run"
          @hover-wire="hoveredWireId = $event"
          @pin-wire="pinnedWireId = $event"
        />
      </aside>
    </div>
  </div>
</template>
