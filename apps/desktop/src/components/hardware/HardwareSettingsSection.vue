<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { RefreshCw } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Switch } from '@/components/ui/switch'
import { useHardwareStore } from '@/stores/hardware'

/** Settings → Hardware (Real Boards USB v1, section D). */
const platform = usePlatform()
const hw = useHardwareStore()

onMounted(() => hw.startPortPolling())
onBeforeUnmount(() => hw.stopPortPolling())

const DRIVER_LINKS = {
  ch340: 'https://www.wch-ic.com/downloads/CH341SER_EXE.html',
  cp210x: 'https://www.silabs.com/developer-tools/usb-to-uart-bridge-vcp-drivers',
} as const

const UDEV_RULE = 'SUBSYSTEM=="usb", ATTRS{idVendor}=="2e8a", MODE="0666"'

const os = computed(() => platform.os)

function ids(p: { vid?: string; pid?: string }): string {
  return p.vid && p.pid ? `${p.vid}:${p.pid}` : '—'
}

function open(url: string) {
  void platform.openExternalUrl(url)
}
</script>

<template>
  <section
    aria-labelledby="settings-hardware-heading"
    data-testid="settings-hardware"
    class="flex-1 space-y-4 overflow-y-auto p-4"
  >
    <div>
      <div class="flex items-center justify-between">
        <h3 id="settings-hardware-heading" class="text-[13px] font-medium text-cirku-text">
          Ports
        </h3>
        <button
          type="button"
          data-testid="hardware-refresh"
          class="inline-flex h-7 items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle"
          @click="void hw.refreshPorts()"
        >
          <RefreshCw class="size-3 text-cirku-muted" />
          <span>Refresh</span>
        </button>
      </div>
      <p v-if="hw.portsError" role="alert" class="mt-1 text-[11px] text-status-error">
        {{ hw.portsError }}
      </p>
      <div
        v-if="hw.ports.length === 0"
        class="mt-2 rounded-lg border border-cirku-border px-3 py-3 text-xs text-cirku-muted"
      >
        No ports found. Plug in a board with a USB cable, then press Refresh.
      </div>
      <ul v-else class="mt-2 divide-y divide-cirku-border rounded-lg border border-cirku-border">
        <li
          v-for="p in hw.ports"
          :key="p.address"
          class="flex items-center justify-between gap-3 px-3 py-2 text-xs"
          data-testid="hardware-port-row"
        >
          <div class="min-w-0">
            <div class="font-mono font-medium text-cirku-text">{{ p.address }}</div>
            <div class="truncate text-[11px] text-cirku-muted">
              {{ p.detectedName ?? p.label ?? 'Unknown device' }}
            </div>
          </div>
          <span class="shrink-0 font-mono text-[11px] text-cirku-muted">{{ ids(p) }}</span>
        </li>
      </ul>
    </div>

    <label class="flex items-start justify-between gap-3 text-xs">
      <span>
        <span class="block font-medium text-cirku-text">Ask before uploading</span>
        <span class="block text-[11px] text-cirku-muted">
          Confirm before a sketch replaces the program on a real board.
        </span>
      </span>
      <Switch
        :model-value="hw.settings.askBeforeUploading"
        aria-label="Ask before uploading"
        data-testid="hardware-ask-before-upload"
        @update:model-value="(v: boolean) => hw.setAskBeforeUploading(v)"
      />
    </label>

    <div data-testid="hardware-help">
      <h3 class="text-[13px] font-medium text-cirku-text">My board isn't listed</h3>
      <div v-if="os === 'windows'" class="mt-1.5 space-y-1.5 text-xs text-cirku-muted">
        <p>
          Many clone boards use a CH340 or CP210x USB chip. Windows needs a driver for it. Install
          the one for your chip, then unplug and replug the board.
        </p>
        <p class="flex gap-3">
          <button type="button" class="text-brand underline" @click="open(DRIVER_LINKS.ch340)">
            CH340 driver (WCH)
          </button>
          <button type="button" class="text-brand underline" @click="open(DRIVER_LINKS.cp210x)">
            CP210x driver (Silicon Labs)
          </button>
        </p>
      </div>
      <div v-else-if="os === 'macos'" class="mt-1.5 space-y-1.5 text-xs text-cirku-muted">
        <p>
          Most boards work without a driver. Clone boards with a CH340 or CP210x chip may need one
          from the chip maker. Then unplug and replug the board.
        </p>
        <p class="flex gap-3">
          <button type="button" class="text-brand underline" @click="open(DRIVER_LINKS.ch340)">
            CH340 driver (WCH)
          </button>
          <button type="button" class="text-brand underline" @click="open(DRIVER_LINKS.cp210x)">
            CP210x driver (Silicon Labs)
          </button>
        </p>
      </div>
      <div v-else class="mt-1.5 space-y-1.5 text-xs text-cirku-muted">
        <p>
          Cirku needs permission to open the port. Add yourself to the
          <code class="font-mono">dialout</code> group, then log out and in:
        </p>
        <pre
          class="rounded bg-cirku-subtle px-2 py-1 font-mono text-[11px] text-cirku-text select-text"
        >
sudo usermod -a -G dialout $USER</pre>
        <p>
          For a Raspberry Pi Pico, add this udev rule (a file in
          <code class="font-mono">/etc/udev/rules.d/</code>) and replug the board:
        </p>
        <pre
          class="rounded bg-cirku-subtle px-2 py-1 font-mono text-[11px] break-all whitespace-pre-wrap text-cirku-text select-text"
          >{{ UDEV_RULE }}</pre>
      </div>
    </div>
  </section>
</template>
