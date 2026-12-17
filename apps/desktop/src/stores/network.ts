import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { SimNetworkState, SimPacketRow, SimStationState } from '@/sim/simTypes'

/** Rows kept in the packet inspector (oldest dropped first). */
export const MAX_PACKET_ROWS = 5000
/** Samples kept per topic for dashboard line charts. */
export const MAX_TOPIC_SAMPLES = 2000

export interface TopicSample {
  /** Simulated time in seconds. */
  readonly t: number
  readonly value: string
}

/**
 * Live network data while running (Network and Dashboard v1, sections A–E): routers, Wi-Fi
 * devices, the broker's topics, packet inspector rows and per-topic history for the dashboard.
 * Fed by the simulation store from worker snapshots; commands go back through it.
 */
export const useNetworkStore = defineStore('network', () => {
  const state = shallowRef<SimNetworkState | null>(null)
  const packets = shallowRef<SimPacketRow[]>([])
  /** Packet inspector Pause: new rows are not added while paused. */
  const paused = ref(false)
  const topicHistory = shallowRef<Record<string, TopicSample[]>>({})
  const lastCounts = new Map<string, number>()

  const stationsById = computed(() => {
    const map: Record<string, SimStationState> = {}
    for (const s of state.value?.stations ?? []) map[s.id] = s
    return map
  })

  function apply(next: SimNetworkState | undefined, rows: SimPacketRow[] | undefined) {
    if (next) {
      state.value = next
      let history: Record<string, TopicSample[]> | null = null
      for (const t of next.topics) {
        if (lastCounts.get(t.topic) === t.count) continue
        lastCounts.set(t.topic, t.count)
        history ??= { ...topicHistory.value }
        const list = [...(history[t.topic] ?? []), { t: Number(t.atNs) / 1e9, value: t.payload }]
        history[t.topic] = list.length > MAX_TOPIC_SAMPLES ? list.slice(-MAX_TOPIC_SAMPLES) : list
      }
      if (history) topicHistory.value = history
    }
    if (rows && rows.length > 0 && !paused.value) {
      const merged = [...packets.value, ...rows]
      packets.value = merged.length > MAX_PACKET_ROWS ? merged.slice(-MAX_PACKET_ROWS) : merged
    }
  }

  /** A new run starts with an empty inspector and history. */
  function reset() {
    state.value = null
    packets.value = []
    topicHistory.value = {}
    lastCounts.clear()
  }

  function clearPackets() {
    packets.value = []
  }

  function setPaused(next: boolean) {
    paused.value = next
  }

  return {
    state,
    packets,
    paused,
    topicHistory,
    stationsById,
    apply,
    reset,
    clearPackets,
    setPaused,
  }
})
