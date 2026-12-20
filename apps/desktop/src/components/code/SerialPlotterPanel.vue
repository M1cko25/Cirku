<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Ban, Pause, Play } from '@lucide/vue'
import { formatSimTime } from '@/services/serialBuffer'
import { SerialPlotterBuffer, type PlotterSnapshot } from '@/services/serialPlotter'
import SerialSourceSelect from '@/components/hardware/SerialSourceSelect.vue'
import { useCompilerStore } from '@/stores/compiler'
import { useHardwareStore } from '@/stores/hardware'
import { useSimulationStore } from '@/stores/simulation'

const compilerStore = useCompilerStore()
const simStore = useSimulationStore()
const hw = useHardwareStore()

/** The plotter follows the Serial Monitor's source (Real Boards USB v1, section C). */
const isReal = computed(() => hw.serialSource.kind === 'real')
const REAL_KEY = 'real-port'

const paused = ref(false)
const revision = ref(0)
const buffersByBoard = new Map<string, SerialPlotterBuffer>()

const activeBoard = computed(() => compilerStore.resolvedActiveBoard)

function getBuffer(boardId: string): SerialPlotterBuffer {
  let buf = buffersByBoard.get(boardId)
  if (!buf) {
    buf = new SerialPlotterBuffer(200)
    buffersByBoard.set(boardId, buf)
  }
  return buf
}

let unsubSerial: (() => void) | null = null
let unsubReal: (() => void) | null = null

onMounted(() => {
  hw.retainSerial()
  unsubReal = hw.onRealLine((line) => {
    if (paused.value) return
    if (getBuffer(REAL_KEY).pushLine(line.text, line.timeNs)) revision.value++
  })
  // Seed buffer from any already-emitted serial lines for the active board
  if (activeBoard.value) {
    const existing = simStore.serialLinesByBoardId[activeBoard.value.id] ?? []
    const buf = getBuffer(activeBoard.value.id)
    for (const line of existing) {
      buf.pushLine(line.text, line.timeNs)
    }
    revision.value++
  }

  unsubSerial = simStore.onSerialLine((boardId, line) => {
    if (paused.value) return
    if (getBuffer(boardId).pushLine(line.text, line.timeNs)) {
      revision.value++
    }
  })
})

onBeforeUnmount(() => {
  hw.releaseSerial()
  unsubReal?.()
  unsubReal = null
  unsubSerial?.()
  unsubSerial = null
})

// A new real source starts a fresh plot.
watch(
  () => hw.realPort,
  () => {
    buffersByBoard.delete(REAL_KEY)
    revision.value++
  },
)

watch(
  () => simStore.status,
  (next, prev) => {
    if (prev === 'idle' && next === 'running') {
      buffersByBoard.clear()
      revision.value++
    }
  },
)

const snapshot = computed<PlotterSnapshot>(() => {
  void revision.value
  if (isReal.value) return getBuffer(REAL_KEY).getSnapshot()
  const board = activeBoard.value
  if (!board) {
    return { series: [], samples: [], minVal: 0, maxVal: 100, minTimeMs: 0, maxTimeMs: 1000 }
  }
  return getBuffer(board.id).getSnapshot()
})

const VIEW_W = 600
const VIEW_H = 140
const PAD_L = 42
const PAD_R = 12
const PAD_T = 10
const PAD_B = 20

const seriesPaths = computed(() => {
  const snap = snapshot.value
  if (snap.samples.length === 0) return []

  const plotW = VIEW_W - PAD_L - PAD_R
  const plotH = VIEW_H - PAD_T - PAD_B
  const tSpan = Math.max(1, snap.maxTimeMs - snap.minTimeMs)
  const vSpan = Math.max(1e-6, snap.maxVal - snap.minVal)

  return snap.series.map((s) => {
    const pts: string[] = []
    let latestValue: number | null = null
    for (const sample of snap.samples) {
      const val = sample.values[s.index]
      if (typeof val !== 'number') continue
      latestValue = val
      const x =
        snap.samples.length === 1
          ? PAD_L + plotW / 2
          : PAD_L + ((sample.timeMs - snap.minTimeMs) / tSpan) * plotW
      const y = PAD_T + (1 - (val - snap.minVal) / vSpan) * plotH
      pts.push(`${pts.length === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`)
    }
    return {
      ...s,
      path: pts.join(' '),
      latestValue,
    }
  })
})

function clearPlot() {
  if (isReal.value) {
    getBuffer(REAL_KEY).clear()
    revision.value++
    return
  }
  if (!activeBoard.value) return
  getBuffer(activeBoard.value.id).clear()
  revision.value++
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-cirku-panel select-none">
    <!-- Header with legend + Pause / Clear -->
    <div
      class="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-cirku-border px-3"
    >
      <div class="flex min-w-0 items-center gap-3 overflow-x-auto text-xs">
        <span class="shrink-0 font-medium text-cirku-text"> Plotter </span>
        <SerialSourceSelect :include-pis="false" />
        <span
          v-if="isReal"
          data-testid="real-board-badge"
          class="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700"
        >
          Real board
        </span>
        <div v-if="seriesPaths.length > 0" class="flex items-center gap-2.5">
          <span
            v-for="s in seriesPaths"
            :key="s.index"
            class="inline-flex shrink-0 items-center gap-1 font-mono text-[11px] text-cirku-text"
          >
            <span
              class="size-2 rounded-full"
              :style="{ backgroundColor: s.color }"
              aria-hidden="true"
            />
            <span>{{ s.label }}</span>
            <span v-if="s.latestValue !== null" class="text-cirku-muted">
              {{ Number(s.latestValue.toFixed(2)) }}
            </span>
          </span>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <button
          type="button"
          :aria-pressed="paused"
          :title="paused ? 'Resume plotting' : 'Pause plotting'"
          class="inline-flex h-6 items-center gap-1 rounded border border-cirku-border bg-cirku-panel px-2 text-[11px] text-cirku-text transition-colors hover:bg-cirku-subtle"
          @click="paused = !paused"
        >
          <Play v-if="paused" class="size-3" />
          <Pause v-else class="size-3" />
          <span>{{ paused ? 'Resume' : 'Pause' }}</span>
        </button>

        <button
          type="button"
          title="Clear plotter"
          aria-label="Clear plotter"
          class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
          @click="clearPlot"
        >
          <Ban class="size-3.5" />
        </button>
      </div>
    </div>

    <!-- Chart area -->
    <div class="min-h-0 flex-1 overflow-hidden p-2">
      <div
        v-if="snapshot.samples.length === 0"
        class="flex h-full items-center justify-center text-center text-xs text-cirku-muted"
      >
        Print numbers over Serial (e.g. <code class="mx-1 font-mono">Serial.println(val);</code>) to
        plot them over sim time
      </div>

      <svg
        v-else
        :viewBox="`0 0 ${VIEW_W} ${VIEW_H}`"
        preserveAspectRatio="none"
        class="h-full w-full"
        aria-label="Serial plotter chart"
      >
        <!-- Horizontal grid lines -->
        <line
          :x1="PAD_L"
          :x2="VIEW_W - PAD_R"
          :y1="PAD_T"
          :y2="PAD_T"
          stroke="#e4e4e7"
          stroke-width="1"
        />
        <line
          :x1="PAD_L"
          :x2="VIEW_W - PAD_R"
          :y1="(PAD_T + VIEW_H - PAD_B) / 2"
          :y2="(PAD_T + VIEW_H - PAD_B) / 2"
          stroke="#f1f1f3"
          stroke-width="1"
          stroke-dasharray="3 3"
        />
        <line
          :x1="PAD_L"
          :x2="VIEW_W - PAD_R"
          :y1="VIEW_H - PAD_B"
          :y2="VIEW_H - PAD_B"
          stroke="#e4e4e7"
          stroke-width="1"
        />

        <!-- Y-axis min / mid / max labels -->
        <text
          :x="PAD_L - 6"
          :y="PAD_T + 4"
          text-anchor="end"
          font-size="9"
          fill="#71717a"
          font-family="monospace"
        >
          {{ Number(snapshot.maxVal.toFixed(1)) }}
        </text>
        <text
          :x="PAD_L - 6"
          :y="(PAD_T + VIEW_H - PAD_B) / 2 + 3"
          text-anchor="end"
          font-size="9"
          fill="#71717a"
          font-family="monospace"
        >
          {{ Number(((snapshot.minVal + snapshot.maxVal) / 2).toFixed(1)) }}
        </text>
        <text
          :x="PAD_L - 6"
          :y="VIEW_H - PAD_B + 3"
          text-anchor="end"
          font-size="9"
          fill="#71717a"
          font-family="monospace"
        >
          {{ Number(snapshot.minVal.toFixed(1)) }}
        </text>

        <!-- X-axis sim time labels -->
        <text
          :x="PAD_L"
          :y="VIEW_H - 5"
          text-anchor="start"
          font-size="9"
          fill="#71717a"
          font-family="monospace"
        >
          {{ formatSimTime(BigInt(Math.round(snapshot.minTimeMs * 1_000_000))) }}
        </text>
        <text
          :x="VIEW_W - PAD_R"
          :y="VIEW_H - 5"
          text-anchor="end"
          font-size="9"
          fill="#71717a"
          font-family="monospace"
        >
          {{ formatSimTime(BigInt(Math.round(snapshot.maxTimeMs * 1_000_000))) }}
        </text>

        <!-- Data polylines -->
        <path
          v-for="s in seriesPaths"
          :key="s.index"
          :d="s.path"
          fill="none"
          :stroke="s.color"
          stroke-width="1.8"
          stroke-linejoin="round"
          stroke-linecap="round"
          vector-effect="non-scaling-stroke"
        />
      </svg>
    </div>
  </div>
</template>
