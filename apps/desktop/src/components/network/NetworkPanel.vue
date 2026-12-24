<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, ChevronRight, PanelLeftClose, Router, Server } from '@lucide/vue'
import ManualLink from '@/components/common/ManualLink.vue'
import MqttPublishForm from '@/components/network/MqttPublishForm.vue'
import MqttTopicTree from '@/components/network/MqttTopicTree.vue'
import RealNetworkSection from '@/components/network/RealNetworkSection.vue'
import RouterOutageControl from '@/components/network/RouterOutageControl.vue'
import SignalBars from '@/components/network/SignalBars.vue'
import { Separator } from '@/components/ui/separator'
import { useNetworkView } from '@/composables/useNetworkView'
import { MANUAL_PAGES } from '@/services/manual'
import { CIRKU_BROKER_URL, type StationDot } from '@/services/networkFormat'
import { useEditorStore } from '@/stores/editor'
import { useNetworkStore } from '@/stores/network'
import { useSimulationStore } from '@/stores/simulation'

const editorStore = useEditorStore()
const networkStore = useNetworkStore()
const simStore = useSimulationStore()
const { routers, devices } = useNetworkView()

const topics = computed(() => (simStore.isLive ? (networkStore.state?.topics ?? []) : []))
const publishOpen = ref(false)

const dotClass: Record<StationDot, string> = {
  connected: 'bg-status-run',
  connecting: 'bg-status-warn',
  offline: 'bg-cirku-border-strong',
}
</script>

<template>
  <aside aria-label="Network" class="flex h-full min-h-0 flex-col bg-cirku-panel select-none">
    <!-- Header -->
    <div class="flex shrink-0 items-center justify-between border-b border-cirku-border px-3 py-3">
      <div class="flex items-baseline gap-2">
        <h2 class="text-[14px] font-semibold text-cirku-text">Network</h2>
        <span class="text-[11px] text-cirku-muted">
          {{ devices.length }} {{ devices.length === 1 ? 'device' : 'devices' }}
        </span>
      </div>
      <button
        type="button"
        aria-label="Collapse left panel"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.setLeftCollapsed(true)"
      >
        <PanelLeftClose class="size-3.5" />
      </button>
    </div>

    <div class="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
      <RealNetworkSection />

      <Separator class="bg-cirku-border" />

      <!-- Routers (A, with E's Outage control) -->
      <section class="space-y-2" aria-label="Routers">
        <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Routers</h3>
        <p v-if="routers.length === 0" class="text-[11px] text-cirku-muted">
          No Wi-Fi router yet. Add one from Parts.
        </p>
        <ul v-else class="space-y-1.5">
          <li
            v-for="router in routers"
            :key="router.id"
            data-testid="router-row"
            class="space-y-1.5 rounded-md border border-cirku-border p-2"
          >
            <button
              type="button"
              class="flex w-full items-center gap-2 text-left text-xs"
              @click="editorStore.selectPart(router.id)"
            >
              <Router class="size-3.5 shrink-0 text-cirku-muted" aria-hidden="true" />
              <span class="min-w-0 flex-1 truncate font-medium text-cirku-text">
                {{ router.ssid || router.name }}
              </span>
              <span class="shrink-0 text-[10.5px] text-cirku-muted">
                {{ router.connected }} connected
              </span>
            </button>
            <RouterOutageControl :router="router" />
          </li>
        </ul>
      </section>

      <Separator class="bg-cirku-border" />

      <!-- Devices -->
      <section class="space-y-2" aria-label="Devices">
        <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Devices</h3>
        <p v-if="devices.length === 0" class="text-[11px] text-cirku-muted">
          No Wi-Fi boards yet (ESP32, ESP8266, Pico W, Pi).
        </p>
        <ul v-else class="space-y-0.5">
          <li v-for="device in devices" :key="device.id">
            <button
              type="button"
              data-testid="device-row"
              :class="[
                'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
                editorStore.selectedPartId === device.id
                  ? 'bg-brand-subtle text-brand'
                  : 'text-cirku-text hover:bg-cirku-subtle',
              ]"
              @click="editorStore.selectPart(device.id)"
            >
              <span
                :data-status="device.dot"
                :title="device.statusLabel"
                :aria-label="device.statusLabel"
                role="img"
                :class="['size-2 shrink-0 rounded-full', dotClass[device.dot]]"
              />
              <span class="min-w-0 flex-1 truncate">{{ device.name }}</span>
              <span class="shrink-0 font-mono text-[10.5px] text-cirku-muted">
                {{ device.ip ?? '—' }}
              </span>
              <span
                v-if="device.wired"
                class="shrink-0 font-mono text-[10.5px] text-cirku-muted"
                data-testid="device-mac"
                :title="'Ethernet cable to the router, MAC ' + (device.mac ?? 'not set yet')"
              >
                {{ device.mac ?? 'LAN' }}
              </span>
              <SignalBars v-else :rssi-dbm="device.rssiDbm" show-dbm />
            </button>
            <p
              v-if="device.station?.status === 'no_ap'"
              role="status"
              class="flex items-center gap-2 pr-2 pb-1 pl-6 text-[11px] text-status-warn"
            >
              {{ device.statusLabel }}
              <ManualLink :path="MANUAL_PAGES.noWifi" about="Wi-Fi connections" class="ml-auto" />
            </p>
          </li>
        </ul>
      </section>

      <Separator class="bg-cirku-border" />

      <!-- Cirku broker -->
      <section class="space-y-2" aria-label="Cirku broker">
        <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
          Cirku broker
        </h3>
        <div class="flex items-center gap-2 rounded-md border border-cirku-border p-2">
          <Server class="size-3.5 shrink-0 text-cirku-muted" aria-hidden="true" />
          <div class="min-w-0 flex-1">
            <p class="truncate font-mono text-[11px] text-cirku-text">{{ CIRKU_BROKER_URL }}</p>
            <p class="text-[10.5px] text-cirku-muted">Always on while running</p>
          </div>
          <span
            :class="[
              'size-2 shrink-0 rounded-full',
              simStore.isLive ? 'bg-status-run' : 'bg-cirku-border-strong',
            ]"
            :title="simStore.isLive ? 'Running' : 'Stopped'"
          />
        </div>

        <div class="space-y-1">
          <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
            Topics
          </h4>
          <p v-if="!simStore.isLive" class="text-[11px] text-cirku-muted">
            Run the simulation to see topics
          </p>
          <p v-else-if="topics.length === 0" class="text-[11px] text-cirku-muted">
            No messages yet
          </p>
          <MqttTopicTree v-else :topics="topics" />
        </div>

        <div class="space-y-1.5">
          <button
            type="button"
            :aria-expanded="publishOpen"
            class="inline-flex items-center gap-1 text-[11px] font-medium text-cirku-text hover:text-brand"
            @click="publishOpen = !publishOpen"
          >
            <ChevronDown v-if="publishOpen" class="size-3" aria-hidden="true" />
            <ChevronRight v-else class="size-3" aria-hidden="true" />
            Publish…
          </button>
          <MqttPublishForm v-if="publishOpen" />
        </div>
      </section>
    </div>
  </aside>
</template>
