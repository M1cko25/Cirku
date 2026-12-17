<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useSimulationStore } from '@/stores/simulation'
import type { PiTerminalSession } from './piTerminalHost'

/**
 * Raspberry Pi Terminal tab (Network and Dashboard v1, section F): a thin xterm.js view over a
 * `PiTerminalSession`. All shell behaviour lives in `services/piShell.ts`.
 */
const props = defineProps<{
  session: PiTerminalSession
  /** Board name shown in the header. */
  boardName: string
}>()

const simStore = useSimulationStore()
const containerRef = ref<HTMLElement | null>(null)
const unavailable = ref(false)

type XTerminal = import('@xterm/xterm').Terminal
let term: XTerminal | null = null
let fitAddon: import('@xterm/addon-fit').FitAddon | null = null
let detach: (() => void) | null = null
let resizeObserver: ResizeObserver | null = null
let disposed = false

function bind(session: PiTerminalSession) {
  if (!term) return
  detach?.()
  term.reset()
  term.write(session.scrollback())
  detach = session.attach((ansi) => term?.write(ansi))
  session.shell.resize(term.cols, term.rows)
}

function fit() {
  if (!term || !fitAddon) return
  try {
    fitAddon.fit()
  } catch {
    return
  }
  props.session.shell.resize(term.cols, term.rows)
}

onMounted(async () => {
  // jsdom (tests) has no canvas / layout: the shell logic is tested on its own.
  if (typeof window === 'undefined' || typeof ResizeObserver === 'undefined') {
    unavailable.value = true
    return
  }
  try {
    const [{ Terminal }, { FitAddon }] = await Promise.all([
      import('@xterm/xterm'),
      import('@xterm/addon-fit'),
      import('@xterm/xterm/css/xterm.css'),
    ])
    if (disposed || !containerRef.value) return
    term = new Terminal({
      cursorBlink: true,
      convertEol: false,
      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
      fontSize: 12,
      lineHeight: 1.2,
      scrollback: 5000,
      theme: {
        background: '#0f1115',
        foreground: '#e4e4e7',
        cursor: '#e0501f',
        selectionBackground: '#3f3f46',
        black: '#18181b',
        green: '#4ade80',
        brightGreen: '#86efac',
        blue: '#60a5fa',
        brightBlue: '#93c5fd',
        red: '#f87171',
      },
    })
    fitAddon = new FitAddon()
    term.loadAddon(fitAddon)
    term.open(containerRef.value)
    term.onData((data) => props.session.shell.handleInput(data))
    fit()
    bind(props.session)
    term.focus()
    resizeObserver = new ResizeObserver(() => fit())
    resizeObserver.observe(containerRef.value)
  } catch {
    unavailable.value = true
  }
})

watch(
  () => props.session,
  (next) => bind(next),
)

onBeforeUnmount(() => {
  disposed = true
  detach?.()
  resizeObserver?.disconnect()
  term?.dispose()
  term = null
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-[#0f1115]">
    <div
      class="flex h-7 shrink-0 items-center gap-1.5 border-b border-white/10 px-3 text-xs font-medium text-zinc-300 select-none"
    >
      <span
        :class="[
          'size-2 shrink-0 rounded-full',
          simStore.isRunning ? 'bg-status-run' : 'bg-zinc-600',
        ]"
        aria-hidden="true"
      />
      <span class="truncate">Terminal · {{ boardName }}</span>
      <span class="ml-auto text-[10px] font-normal text-zinc-500">
        {{ simStore.isLive ? 'Ctrl+C stops the simulation' : "type 'help'" }}
      </span>
    </div>
    <div
      v-if="unavailable"
      class="flex flex-1 items-center justify-center p-4 text-xs text-zinc-400"
      data-testid="terminal-unavailable"
    >
      The terminal could not start in this window.
    </div>
    <div
      v-else
      ref="containerRef"
      class="min-h-0 flex-1 overflow-hidden px-2 py-1"
      aria-label="Raspberry Pi terminal"
    />
  </div>
</template>
