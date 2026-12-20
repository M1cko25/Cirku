<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Ban, Copy, Pause, Play, Search, X } from '@lucide/vue'
import {
  copyAsCurl,
  filterPackets,
  formatDelay,
  formatPacketTime,
  formatSize,
  isFailedPacket,
  PACKET_TYPES,
  packetTarget,
  payloadHex,
  payloadText,
  realErrorText,
} from '@/services/packetFormat'
import type { SimPacketRow } from '@/sim/simTypes'
import { useNetworkStore } from '@/stores/network'
import { useSimulationStore } from '@/stores/simulation'

/** Packet inspector (Network and Dashboard v1, section C). */

const ROW_HEIGHT = 24
/** Extra rows rendered above / below the visible window. */
const OVERSCAN = 12
/** Rows rendered when the viewport has no measured height yet (first paint, tests). */
const FALLBACK_VISIBLE_ROWS = 40

const networkStore = useNetworkStore()
const simStore = useSimulationStore()

const query = ref('')
const activeTypes = ref<Set<string>>(new Set())
const selectedSeq = ref<number | null>(null)
const realOnly = ref(false)
const curlCopied = ref(false)

const scrollEl = ref<HTMLElement | null>(null)
const scrollTop = ref(0)
const viewportHeight = ref(0)
const followTail = ref(true)

const rows = computed(() =>
  filterPackets(networkStore.packets, {
    query: query.value,
    types: activeTypes.value,
    realOnly: realOnly.value,
  }),
)

const visibleCount = computed(() =>
  viewportHeight.value > 0
    ? Math.ceil(viewportHeight.value / ROW_HEIGHT) + OVERSCAN * 2
    : FALLBACK_VISIBLE_ROWS,
)

const startIndex = computed(() =>
  Math.max(
    0,
    Math.min(
      Math.floor(scrollTop.value / ROW_HEIGHT) - OVERSCAN,
      rows.value.length - visibleCount.value,
    ),
  ),
)

const windowRows = computed(() =>
  rows.value.slice(startIndex.value, startIndex.value + visibleCount.value),
)

const padTop = computed(() => startIndex.value * ROW_HEIGHT)
const padBottom = computed(() =>
  Math.max(0, (rows.value.length - startIndex.value - windowRows.value.length) * ROW_HEIGHT),
)

const selected = computed<SimPacketRow | null>(() => {
  if (selectedSeq.value === null) return null
  return networkStore.packets.find((r) => r.seq === selectedSeq.value) ?? null
})

const selectedPayload = computed(() => selected.value?.detail?.payload ?? null)

const curl = computed(() => (selected.value ? copyAsCurl(selected.value) : null))

/** MQTT and HTTP rows get a REAL / MOCK badge (8.5). */
function isNetCall(row: SimPacketRow): boolean {
  return row.type === 'HTTP' || row.type === 'MQTT'
}

async function copyCurl() {
  if (!curl.value) return
  await navigator.clipboard?.writeText(curl.value)
  curlCopied.value = true
  setTimeout(() => (curlCopied.value = false), 1500)
}

function toggleType(type: string) {
  const next = new Set(activeTypes.value)
  if (next.has(type)) next.delete(type)
  else next.add(type)
  activeTypes.value = next
}

function onScroll() {
  const el = scrollEl.value
  if (!el) return
  scrollTop.value = el.scrollTop
  viewportHeight.value = el.clientHeight
  followTail.value = el.scrollHeight - el.scrollTop - el.clientHeight < ROW_HEIGHT * 2
}

watch(
  () => rows.value.length,
  () => {
    if (!followTail.value) return
    void nextTick(() => {
      const el = scrollEl.value
      if (!el) return
      el.scrollTop = el.scrollHeight
      scrollTop.value = el.scrollTop
      viewportHeight.value = el.clientHeight
    })
  },
)

function clearAll() {
  networkStore.clearPackets()
  selectedSeq.value = null
  followTail.value = true
}

function headerEntries(headers: Readonly<Record<string, string>> | undefined): [string, string][] {
  return headers ? Object.entries(headers) : []
}

const emptyMessage = computed(() => {
  if (networkStore.packets.length > 0) return 'No packets match the filter'
  return simStore.isLive
    ? 'Waiting for network traffic…'
    : 'Run a project with Wi-Fi boards to see MQTT, HTTP, TCP and UDP traffic'
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col bg-cirku-panel select-none">
    <!-- Header: title · filter · type chips · Pause · Clear -->
    <div
      class="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-cirku-border px-3"
    >
      <div class="flex min-w-0 items-center gap-2 text-xs">
        <span class="shrink-0 font-medium text-cirku-text">Network</span>
        <span class="shrink-0 font-mono text-[11px] text-cirku-muted" data-testid="packet-count">
          {{ rows.length
          }}{{
            rows.length !== networkStore.packets.length ? ` / ${networkStore.packets.length}` : ''
          }}
        </span>
        <label class="relative flex min-w-0 items-center">
          <Search class="pointer-events-none absolute left-1.5 size-3 text-cirku-muted" />
          <input
            v-model="query"
            type="text"
            placeholder="Filter…"
            aria-label="Filter packets"
            class="h-6 w-40 min-w-0 rounded border border-cirku-border bg-cirku-panel pr-1.5 pl-5.5 text-[11px] text-cirku-text outline-none placeholder:text-cirku-muted focus:border-brand"
          />
        </label>
        <div class="flex items-center gap-1" role="group" aria-label="Packet types">
          <button
            v-for="type in PACKET_TYPES"
            :key="type"
            type="button"
            :aria-pressed="activeTypes.has(type)"
            :class="[
              'h-5.5 rounded-full border px-2 font-mono text-[10px] font-medium transition-colors',
              activeTypes.has(type)
                ? 'border-brand bg-brand/10 text-brand'
                : 'border-cirku-border text-cirku-muted hover:text-cirku-text',
            ]"
            @click="toggleType(type)"
          >
            {{ type }}
          </button>
          <button
            type="button"
            :aria-pressed="realOnly"
            :class="[
              'h-5.5 rounded-full border px-2 text-[10px] font-medium transition-colors',
              realOnly
                ? 'border-status-warn bg-status-warn/10 text-status-warn'
                : 'border-cirku-border text-cirku-muted hover:text-cirku-text',
            ]"
            @click="realOnly = !realOnly"
          >
            Real only
          </button>
        </div>
      </div>

      <div class="flex shrink-0 items-center gap-1">
        <button
          type="button"
          :aria-pressed="networkStore.paused"
          :title="networkStore.paused ? 'Resume capturing packets' : 'Pause capturing packets'"
          class="inline-flex h-6 items-center gap-1 rounded border border-cirku-border bg-cirku-panel px-2 text-[11px] text-cirku-text transition-colors hover:bg-cirku-subtle"
          @click="networkStore.setPaused(!networkStore.paused)"
        >
          <Play v-if="networkStore.paused" class="size-3" />
          <Pause v-else class="size-3" />
          <span>{{ networkStore.paused ? 'Resume' : 'Pause' }}</span>
        </button>
        <button
          type="button"
          title="Clear packets"
          aria-label="Clear packets"
          class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
          @click="clearAll"
        >
          <Ban class="size-3.5" />
        </button>
      </div>
    </div>

    <div class="flex min-h-0 flex-1">
      <!-- Table -->
      <div class="flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          class="grid h-6 shrink-0 grid-cols-[76px_minmax(70px,1fr)_minmax(70px,1fr)_92px_minmax(120px,2.5fr)_60px_60px] items-center gap-2 border-b border-cirku-border bg-cirku-subtle/50 px-3 text-[10px] font-medium tracking-wide text-cirku-muted uppercase"
        >
          <span>Time</span>
          <span>From</span>
          <span>To</span>
          <span>Type</span>
          <span>Topic / URL</span>
          <span class="text-right">Size</span>
          <span class="text-right">Delay ms</span>
        </div>
        <div
          ref="scrollEl"
          class="min-h-0 flex-1 overflow-y-auto font-mono text-[11px]"
          role="table"
          aria-label="Network packets"
          @scroll="onScroll"
        >
          <div
            v-if="rows.length === 0"
            class="flex h-full items-center justify-center p-4 text-center font-sans text-xs text-cirku-muted"
          >
            {{ emptyMessage }}
          </div>
          <template v-else>
            <div :style="{ height: `${padTop}px` }" aria-hidden="true" />
            <div
              v-for="row in windowRows"
              :key="row.seq"
              role="row"
              :data-seq="row.seq"
              :data-failed="isFailedPacket(row) || undefined"
              :aria-selected="row.seq === selectedSeq"
              :class="[
                'grid h-6 cursor-default grid-cols-[76px_minmax(70px,1fr)_minmax(70px,1fr)_92px_minmax(120px,2.5fr)_60px_60px] items-center gap-2 px-3 whitespace-nowrap',
                row.seq === selectedSeq
                  ? 'bg-brand/10'
                  : isFailedPacket(row)
                    ? 'bg-status-error/8 hover:bg-status-error/12'
                    : 'hover:bg-cirku-subtle/70',
                isFailedPacket(row) ? 'text-status-error' : 'text-cirku-text',
              ]"
              @click="selectedSeq = row.seq"
            >
              <span class="text-cirku-muted">{{ formatPacketTime(row.sentNs) }}</span>
              <span class="truncate">{{ row.from }}</span>
              <span class="truncate">{{ row.to }}</span>
              <span class="flex items-center gap-1 font-semibold">
                {{ row.type }}
                <span
                  v-if="isNetCall(row)"
                  data-testid="route-badge"
                  :class="[
                    'rounded px-1 text-[9px] leading-3.5 font-semibold',
                    row.detail?.real
                      ? 'bg-status-warn/20 text-status-warn'
                      : 'bg-cirku-subtle text-cirku-muted',
                  ]"
                  >{{ row.detail?.real ? 'REAL' : 'MOCK' }}</span
                >
              </span>
              <span class="truncate" :title="packetTarget(row)">{{ packetTarget(row) }}</span>
              <span class="text-right">{{ formatSize(row.size) }}</span>
              <span class="text-right">{{ formatDelay(row) }}</span>
            </div>
            <div :style="{ height: `${padBottom}px` }" aria-hidden="true" />
          </template>
        </div>
      </div>

      <!-- Details pane -->
      <aside
        v-if="selected"
        aria-label="Packet details"
        class="flex w-80 shrink-0 flex-col border-l border-cirku-border select-text"
      >
        <div
          class="flex h-7 shrink-0 items-center justify-between border-b border-cirku-border px-3 text-xs select-none"
        >
          <span class="font-medium text-cirku-text">
            {{ selected.type }} · #{{ selected.seq }}
          </span>
          <button
            type="button"
            aria-label="Close packet details"
            class="inline-flex size-5 items-center justify-center rounded text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text"
            @click="selectedSeq = null"
          >
            <X class="size-3.5" />
          </button>
        </div>
        <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-[11px]">
          <p
            v-if="isFailedPacket(selected)"
            class="rounded bg-status-error/10 px-2 py-1 font-medium text-status-error"
          >
            {{
              selected.detail?.real && selected.detail.error
                ? `Failed: ${realErrorText(selected.detail.error, selected.detail.elapsedMs)}`
                : 'Not delivered (failed, dropped or disconnected)'
            }}
          </p>
          <dl class="grid grid-cols-[72px_1fr] gap-x-2 gap-y-1">
            <dt class="text-cirku-muted">From</dt>
            <dd class="font-mono break-all">{{ selected.from }}</dd>
            <dt class="text-cirku-muted">To</dt>
            <dd class="font-mono break-all">{{ selected.to }}</dd>
            <dt class="text-cirku-muted">Sent</dt>
            <dd class="font-mono">{{ formatPacketTime(selected.sentNs) }}</dd>
            <dt class="text-cirku-muted">Delay</dt>
            <dd class="font-mono">
              {{ isFailedPacket(selected) ? '—' : `${formatDelay(selected)} ms` }}
            </dd>
            <dt class="text-cirku-muted">Size</dt>
            <dd class="font-mono">{{ formatSize(selected.size) }}</dd>
            <template v-if="selected.retransmits > 0">
              <dt class="text-cirku-muted">Retries</dt>
              <dd class="font-mono">{{ selected.retransmits }}</dd>
            </template>
            <template v-if="selected.detail?.topic !== undefined">
              <dt class="text-cirku-muted">Topic</dt>
              <dd class="font-mono break-all">{{ selected.detail.topic }}</dd>
            </template>
            <template v-if="selected.detail?.qos !== undefined">
              <dt class="text-cirku-muted">QoS</dt>
              <dd class="font-mono">{{ selected.detail.qos }}</dd>
            </template>
            <template v-if="selected.detail?.retained !== undefined">
              <dt class="text-cirku-muted">Retained</dt>
              <dd class="font-mono">{{ selected.detail.retained ? 'yes' : 'no' }}</dd>
            </template>
            <template v-if="selected.detail?.method">
              <dt class="text-cirku-muted">Method</dt>
              <dd class="font-mono">{{ selected.detail.method }}</dd>
            </template>
            <template v-if="selected.detail?.url">
              <dt class="text-cirku-muted">URL</dt>
              <dd class="font-mono break-all">{{ selected.detail.url }}</dd>
            </template>
            <template v-if="selected.detail?.status !== undefined">
              <dt class="text-cirku-muted">Status</dt>
              <dd class="font-mono">{{ selected.detail.status }}</dd>
            </template>
            <template v-if="selected.detail?.real">
              <dt class="text-cirku-muted">Route</dt>
              <dd class="font-mono text-status-warn">REAL internet</dd>
              <template v-if="selected.detail.elapsedMs !== undefined">
                <dt class="text-cirku-muted">Took</dt>
                <dd class="font-mono" data-testid="real-elapsed">
                  {{ Math.round(selected.detail.elapsedMs) }} ms
                </dd>
              </template>
              <template v-if="selected.detail.error">
                <dt class="text-cirku-muted">Error</dt>
                <dd class="font-mono break-all" data-testid="real-error">
                  {{ realErrorText(selected.detail.error, selected.detail.elapsedMs) }}
                </dd>
              </template>
            </template>
            <template v-if="!selected.detail">
              <dt class="text-cirku-muted">Summary</dt>
              <dd class="break-all">{{ selected.summary }}</dd>
            </template>
          </dl>

          <button
            v-if="curl"
            type="button"
            class="inline-flex h-6 items-center gap-1 rounded border border-cirku-border bg-cirku-panel px-2 text-[11px] text-cirku-text select-none hover:bg-cirku-subtle"
            @click="copyCurl"
          >
            <Copy class="size-3" />
            {{ curlCopied ? 'Copied' : 'Copy as cURL' }}
          </button>

          <section v-if="headerEntries(selected.detail?.headers).length > 0">
            <h4 class="mb-1 font-medium text-cirku-muted">Headers</h4>
            <dl class="space-y-0.5 font-mono">
              <div
                v-for="[name, value] in headerEntries(selected.detail?.headers)"
                :key="name"
                class="break-all"
              >
                <dt class="inline text-cirku-muted">{{ name }}:</dt>
                <dd class="inline">{{ value }}</dd>
              </div>
            </dl>
          </section>

          <template v-if="selectedPayload">
            <section>
              <h4 class="mb-1 font-medium text-cirku-muted">Message (text)</h4>
              <pre
                data-testid="payload-text"
                class="rounded bg-cirku-subtle/70 p-2 font-mono break-all whitespace-pre-wrap"
                >{{ payloadText(selectedPayload) || '(empty)' }}</pre>
            </section>
            <section>
              <h4 class="mb-1 font-medium text-cirku-muted">Message (hex)</h4>
              <pre
                data-testid="payload-hex"
                class="overflow-x-auto rounded bg-cirku-subtle/70 p-2 font-mono text-[10px] leading-4"
                >{{ payloadHex(selectedPayload) }}</pre>
            </section>
          </template>
        </div>
      </aside>
    </div>
  </div>
</template>
