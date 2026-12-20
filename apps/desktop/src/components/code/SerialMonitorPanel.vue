<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Ban, RotateCcw, Send } from '@lucide/vue'
import SerialSourceSelect from '@/components/hardware/SerialSourceSelect.vue'
import { useHardwareStore } from '@/stores/hardware'
import {
  SERIAL_BAUD_RATES,
  type SerialLineEnding,
  type SerialOutputLine,
} from '@/services/serialBuffer'
import { useCompilerStore } from '@/stores/compiler'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const props = withDefaults(
  defineProps<{
    compact?: boolean
    /** Show this board (e.g. a Raspberry Pi) instead of the active Arduino board. */
    boardId?: string | null
  }>(),
  {
    compact: false,
    boardId: null,
  },
)

const compilerStore = useCompilerStore()
const simStore = useSimulationStore()
const projectStore = useProjectStore()
const hw = useHardwareStore()

/** Real source (a USB port) instead of a simulated board (Real Boards USB v1, section C). */
const isReal = computed(() => hw.serialSource.kind === 'real')

onMounted(() => hw.retainSerial())
onBeforeUnmount(() => hw.releaseSerial())

const txDraft = ref('')
const outputEl = ref<HTMLElement | null>(null)
const userScrolledUp = ref(false)

const activeBoard = computed(() => {
  if (props.boardId) {
    const part = projectStore.project.parts.find((p) => p.id === props.boardId)
    if (part) return part
  }
  return compilerStore.resolvedActiveBoard
})

const lines = computed<readonly SerialOutputLine[]>(() => {
  if (isReal.value) return hw.realLines
  const board = activeBoard.value
  if (!board) return []
  return simStore.serialLinesByBoardId[board.id] ?? []
})

const canSend = computed(() =>
  isReal.value
    ? hw.realStatus === 'open' && txDraft.value.length > 0
    : activeBoard.value !== null && simStore.isLive && txDraft.value.length > 0,
)
const inputDisabled = computed(() =>
  isReal.value ? hw.realStatus !== 'open' : !activeBoard.value || !simStore.isLive,
)

/** The standard rates, plus a sketch's unusual one so the picker can show it. */
const baudOptions = computed<readonly number[]>(() => {
  const rates: number[] = [...SERIAL_BAUD_RATES]
  if (isReal.value && !rates.includes(hw.realBaud)) rates.push(hw.realBaud)
  return rates.sort((a, b) => a - b)
})

const lineEndingOptions: readonly { value: SerialLineEnding; label: string }[] = [
  { value: 'none', label: 'No line ending' },
  { value: '\n', label: 'Newline (\\n)' },
  { value: '\r\n', label: 'Both NL & CR (\\r\\n)' },
]

function onScroll() {
  const el = outputEl.value
  if (!el) return
  const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
  userScrolledUp.value = distanceFromBottom > 24
}

watch(
  () => lines.value.length,
  () => {
    if (userScrolledUp.value) return
    nextTick(() => {
      const el = outputEl.value
      if (el) el.scrollTop = el.scrollHeight
    })
  },
)

function onBaudChange(event: Event) {
  const val = Number((event.target as HTMLSelectElement).value)
  if (!Number.isFinite(val)) return
  if (isReal.value) void hw.setRealBaud(val)
  else simStore.setBaudRate(val)
}

function onLineEndingChange(event: Event) {
  const val = (event.target as HTMLSelectElement).value as SerialLineEnding
  simStore.setLineEnding(val)
}

function clearOutput() {
  if (isReal.value) {
    hw.clearRealLines()
    userScrolledUp.value = false
    return
  }
  if (!activeBoard.value) return
  simStore.clearSerial(activeBoard.value.id)
  userScrolledUp.value = false
}

async function submitTx() {
  if (isReal.value) {
    if (hw.realStatus !== 'open') return
    const text = txDraft.value
    const ending = simStore.lineEnding === 'none' ? '' : simStore.lineEnding
    if (!text && !ending) return
    txDraft.value = ''
    await hw.sendReal(text + ending)
    return
  }
  const board = activeBoard.value
  if (!board || !simStore.isLive) return
  const payload = txDraft.value
  if (!payload && simStore.lineEnding === 'none') return
  txDraft.value = ''
  await simStore.sendSerial(board.id, payload)
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-cirku-panel select-text">
    <!-- Header bar: ● Serial · Uno 1 | baud selector | clear -->
    <div
      class="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-cirku-border px-3 select-none"
    >
      <div class="flex min-w-0 items-center gap-1.5 text-xs font-medium text-cirku-text">
        <span
          :class="[
            'size-2 shrink-0 rounded-full',
            (isReal ? hw.realStatus === 'open' : simStore.isRunning)
              ? 'bg-status-run'
              : 'bg-cirku-muted/40',
          ]"
          aria-hidden="true"
        />
        <span v-if="props.compact" class="truncate">
          Serial{{ activeBoard && !isReal ? ` · ${activeBoard.name}` : '' }}
        </span>
        <span v-else>Serial</span>
        <SerialSourceSelect :sim-board-id="props.boardId" />
        <span
          v-if="isReal"
          data-testid="real-board-badge"
          class="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-700"
        >
          Real board
        </span>
      </div>

      <div class="flex items-center gap-1.5">
        <button
          v-if="isReal"
          type="button"
          title="Reset board (toggles DTR)"
          aria-label="Reset board"
          :disabled="hw.realStatus !== 'open'"
          class="inline-flex h-6 items-center gap-1 rounded border border-cirku-border px-1.5 text-[11px] text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:opacity-45"
          @click="void hw.resetBoard()"
        >
          <RotateCcw class="size-3" />
          <span v-if="!props.compact">Reset board</span>
        </button>
        <select
          :value="isReal ? hw.realBaud : simStore.baudRate"
          aria-label="Serial baud rate"
          class="h-6 rounded border border-cirku-border bg-cirku-subtle/70 px-1.5 font-mono text-[11px] text-cirku-text outline-none focus:border-brand"
          @change="onBaudChange"
        >
          <option v-for="rate in baudOptions" :key="rate" :value="rate">{{ rate }} baud</option>
        </select>

        <button
          type="button"
          title="Clear serial output"
          aria-label="Clear serial output"
          class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
          @click="clearOutput"
        >
          <Ban class="size-3.5" />
        </button>
      </div>
    </div>

    <!-- Scrollable output log -->
    <div
      ref="outputEl"
      class="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-5"
      @scroll="onScroll"
    >
      <div
        v-if="isReal && lines.length === 0"
        data-testid="real-serial-empty"
        class="flex h-full items-center justify-center text-center font-sans text-xs text-cirku-muted"
      >
        {{
          hw.realStatus === 'waiting'
            ? `Waiting for ${hw.realPort} to come back…`
            : (hw.realError ?? `Listening on ${hw.realPort}…`)
        }}
      </div>

      <div
        v-else-if="!isReal && !activeBoard"
        class="flex h-full items-center justify-center text-center font-sans text-xs text-cirku-muted"
      >
        Place a programmable board to view Serial output
      </div>

      <div
        v-else-if="lines.length === 0"
        class="flex h-full items-center justify-center text-center font-sans text-xs text-cirku-muted"
      >
        {{
          simStore.isRunning
            ? 'Listening for UART output on Serial…'
            : 'Run a board to see its serial output'
        }}
      </div>

      <div v-else class="space-y-0.5">
        <div
          v-for="line in lines"
          :key="line.id"
          class="flex items-baseline gap-2.5 whitespace-pre-wrap break-all"
        >
          <span class="shrink-0 text-cirku-muted">{{ line.timestamp }}</span>
          <span class="text-cirku-text">{{ line.text }}</span>
        </div>
      </div>
    </div>

    <!-- Bottom input bar: Send to board… + line ending + Send -->
    <form
      class="flex shrink-0 items-center gap-1.5 border-t border-cirku-border px-2.5 py-1.5 select-none"
      @submit.prevent="void submitTx()"
    >
      <input
        v-model="txDraft"
        type="text"
        :disabled="inputDisabled"
        placeholder="Send to board…"
        aria-label="Send to board"
        class="h-7 min-w-0 flex-1 rounded-md border border-cirku-border bg-cirku-panel px-2 font-mono text-xs text-cirku-text outline-none placeholder:font-sans placeholder:text-cirku-muted focus:border-brand focus:ring-2 focus:ring-brand/15 disabled:cursor-not-allowed disabled:bg-cirku-subtle/70 disabled:opacity-60"
      />

      <select
        v-if="!props.compact"
        :value="simStore.lineEnding"
        aria-label="Serial line ending"
        class="h-7 rounded-md border border-cirku-border bg-cirku-subtle/70 px-1.5 text-[11px] text-cirku-text outline-none focus:border-brand"
        @change="onLineEndingChange"
      >
        <option v-for="opt in lineEndingOptions" :key="opt.value" :value="opt.value">
          {{ opt.label }}
        </option>
      </select>

      <button
        type="submit"
        :disabled="!canSend"
        class="inline-flex h-7 items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Send class="size-3" aria-hidden="true" />
        <span>Send</span>
      </button>
    </form>
  </div>
</template>
