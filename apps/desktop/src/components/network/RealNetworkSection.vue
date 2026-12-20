<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import type { RealNetRoute, RealNetworkSettings } from '@cirku/project-format'
import { isTauri } from '@cirku/ui'
import { Eye, EyeOff, Globe, Plus, X } from '@lucide/vue'
import { Switch } from '@/components/ui/switch'
import {
  DEFAULT_REAL_NETWORK,
  guessKind,
  isCirkuHost,
  normalizeHost,
  realHostsFromPackets,
  SECRET_NAME_RE,
} from '@/services/realNet/settings'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'
import { useRealNetStore } from '@/stores/realNet'
import { useSimulationStore } from '@/stores/simulation'

/** "Real network" section of the Network panel (Real Network UI v1, section A). */
const projectStore = useProjectStore()
const networkStore = useNetworkStore()
const realNet = useRealNetStore()
const simStore = useSimulationStore()

const settings = computed<RealNetworkSettings>(
  () => projectStore.project.realNetwork ?? DEFAULT_REAL_NETWORK,
)
const locked = computed(() => projectStore.readOnly)
const secretNames = computed(() => settings.value.secretNames ?? [])

function save(next: RealNetworkSettings) {
  projectStore.run('set_real_network', next)
}

function setEnabled(enabled: boolean) {
  if (enabled) realNet.foreignBanner = false
  save({ ...settings.value, enabled })
}

// ---------------------------------------------------------------- hosts

interface HostRow {
  host: string
  kind: string
  route: RealNetRoute
}

const rows = computed<HostRow[]>(() => {
  const detected = new Map(realHostsFromPackets(networkStore.packets).map((h) => [h.host, h.kind]))
  const out: HostRow[] = settings.value.hosts.map((h) => ({
    host: h.host,
    kind: detected.get(h.host.toLowerCase()) ?? guessKind(h.host) ?? 'Any',
    route: h.route,
  }))
  const known = new Set(out.map((r) => r.host.toLowerCase()))
  for (const [host, kind] of detected) {
    if (!known.has(host) && !isCirkuHost(host)) {
      out.push({ host, kind, route: settings.value.defaultRoute })
    }
  }
  return out
})

function setRoute(row: HostRow, route: RealNetRoute) {
  const hosts = [...settings.value.hosts]
  const i = hosts.findIndex((h) => h.host.toLowerCase() === row.host.toLowerCase())
  if (i >= 0) hosts[i] = { ...hosts[i]!, route }
  else hosts.push({ host: row.host, route })
  save({ ...settings.value, hosts })
}

function removeHost(row: HostRow) {
  save({
    ...settings.value,
    hosts: settings.value.hosts.filter((h) => h.host.toLowerCase() !== row.host.toLowerCase()),
  })
}

function setDefaultRoute(route: RealNetRoute) {
  save({ ...settings.value, defaultRoute: route })
}

const addingHost = ref(false)
const newHost = ref('')
const hostError = ref('')

function addHost() {
  const host = normalizeHost(newHost.value)
  if (!host) {
    hostError.value = 'Type a host like myapp.com or localhost:3000'
    return
  }
  if (isCirkuHost(host)) {
    hostError.value = 'Cirku names always use the built-in broker and mock'
    return
  }
  if (!settings.value.hosts.some((h) => h.host.toLowerCase() === host)) {
    save({ ...settings.value, hosts: [...settings.value.hosts, { host, route: 'real' }] })
  }
  newHost.value = ''
  hostError.value = ''
  addingHost.value = false
}

// -------------------------------------------------------------- secrets

/** Values typed this session; never saved anywhere except the OS keychain, cleared after save. */
const typed = ref<Record<string, string>>({})
const shown = ref<Record<string, boolean>>({})
const saved = ref<Record<string, boolean>>({})
const secretError = ref('')
const addingSecret = ref(false)
const newName = ref('')
const newValue = ref('')

async function refreshStatus() {
  const names = secretNames.value
  if (!isTauri() || names.length === 0) return
  try {
    const flags = await invoke<boolean[]>('realnet_secret_status', {
      projectId: projectStore.project.id,
      names,
    })
    saved.value = Object.fromEntries(names.map((n, i) => [n, flags[i] === true]))
  } catch {
    // No keychain: rows just show "not set".
  }
}
watch(() => [secretNames.value.join(','), projectStore.project.id], refreshStatus, {
  immediate: true,
})

async function storeSecret(name: string, value: string): Promise<boolean> {
  secretError.value = ''
  if (!isTauri()) {
    secretError.value = 'Secrets are stored in the OS keychain, which needs the desktop app.'
    return false
  }
  try {
    await invoke('realnet_secret_set', { projectId: projectStore.project.id, name, value })
    saved.value = { ...saved.value, [name]: value.length > 0 }
    return true
  } catch (err) {
    secretError.value = `Could not save to the keychain: ${String(err)}`
    return false
  }
}

async function saveSecret(name: string) {
  const value = typed.value[name] ?? ''
  if (value.length === 0) return
  if (await storeSecret(name, value)) {
    typed.value = { ...typed.value, [name]: '' }
    shown.value = { ...shown.value, [name]: false }
  }
}

async function addSecret() {
  const name = newName.value.trim().toUpperCase()
  if (!SECRET_NAME_RE.test(name)) {
    secretError.value = 'Use capital letters, digits and _ (like PLANT_API_KEY)'
    return
  }
  if (!secretNames.value.includes(name)) {
    if (newValue.value.length > 0 && !(await storeSecret(name, newValue.value))) return
    save({ ...settings.value, secretNames: [...secretNames.value, name] })
  } else if (newValue.value.length > 0 && !(await storeSecret(name, newValue.value))) return
  newName.value = ''
  newValue.value = ''
  secretError.value = ''
  addingSecret.value = false
}

async function removeSecret(name: string) {
  await storeSecret(name, '')
  save({ ...settings.value, secretNames: secretNames.value.filter((n) => n !== name) })
}
</script>

<template>
  <section class="space-y-2" aria-label="Real network" data-testid="real-network">
    <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
      Real network
    </h3>

    <p
      v-if="realNet.foreignBanner"
      data-testid="real-network-banner"
      class="flex items-start gap-1.5 rounded-md bg-status-warn/15 px-2 py-1.5 text-[11px] text-cirku-text"
    >
      <span class="min-w-0 flex-1">
        This project came from someone else. Real network stays off until you turn it on.
      </span>
      <button
        type="button"
        aria-label="Dismiss"
        class="shrink-0 text-cirku-muted hover:text-cirku-text"
        @click="realNet.foreignBanner = false"
      >
        <X class="size-3" />
      </button>
    </p>

    <div class="flex items-center gap-2 rounded-md border border-cirku-border p-2">
      <Globe class="size-3.5 shrink-0 text-cirku-muted" aria-hidden="true" />
      <label for="real-network-switch" class="min-w-0 flex-1 text-xs text-cirku-text">
        Send to the real internet
      </label>
      <Switch
        id="real-network-switch"
        aria-label="Send to the real internet"
        data-testid="real-network-switch"
        :model-value="settings.enabled"
        :disabled="locked"
        @update:model-value="setEnabled($event === true)"
      />
    </div>
    <p v-if="!settings.enabled" class="text-[10.5px] text-cirku-muted">
      Off: everything goes to the Cirku broker and HTTP mock.
    </p>
    <p v-else-if="simStore.isLive" class="text-[10.5px] text-cirku-muted">
      Changes apply the next time you run.
    </p>

    <template v-if="settings.enabled">
      <div class="space-y-1">
        <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
          Where calls go
        </h4>
        <ul class="space-y-1" data-testid="host-table">
          <li
            v-for="row in rows"
            :key="row.host"
            data-testid="host-row"
            class="flex items-center gap-1.5 rounded-md border border-cirku-border px-2 py-1"
          >
            <span class="min-w-0 flex-1 truncate font-mono text-[11px] text-cirku-text">
              {{ row.host }}
            </span>
            <span class="shrink-0 text-[10px] text-cirku-muted">{{ row.kind }}</span>
            <select
              :aria-label="`Route for ${row.host}`"
              :value="row.route"
              class="h-6 rounded border border-cirku-border bg-cirku-panel px-1 text-[11px] text-cirku-text"
              @change="setRoute(row, ($event.target as HTMLSelectElement).value as RealNetRoute)"
            >
              <option value="real">Real</option>
              <option value="mock">Mock</option>
            </select>
            <button
              type="button"
              :aria-label="`Remove ${row.host}`"
              class="text-cirku-muted hover:text-cirku-text"
              @click="removeHost(row)"
            >
              <X class="size-3" />
            </button>
          </li>
          <li
            data-testid="host-row-default"
            class="flex items-center gap-1.5 rounded-md border border-cirku-border px-2 py-1"
          >
            <span class="min-w-0 flex-1 truncate text-[11px] text-cirku-text">Everything else</span>
            <select
              aria-label="Route for everything else"
              :value="settings.defaultRoute"
              class="h-6 rounded border border-cirku-border bg-cirku-panel px-1 text-[11px] text-cirku-text"
              @change="setDefaultRoute(($event.target as HTMLSelectElement).value as RealNetRoute)"
            >
              <option value="real">Real</option>
              <option value="mock">Mock</option>
            </select>
          </li>
        </ul>

        <form v-if="addingHost" class="flex items-center gap-1.5" @submit.prevent="addHost">
          <input
            v-model="newHost"
            type="text"
            aria-label="New host"
            placeholder="myapp.com or localhost:3000"
            class="h-6 min-w-0 flex-1 rounded border border-cirku-border bg-cirku-panel px-1.5 font-mono text-[11px] text-cirku-text outline-none placeholder:text-cirku-muted focus:border-brand"
          />
          <button
            type="submit"
            class="h-6 rounded border border-cirku-border px-2 text-[11px] text-cirku-text hover:bg-cirku-subtle"
          >
            Add
          </button>
        </form>
        <p v-if="hostError" role="alert" class="text-[10.5px] text-status-error">{{ hostError }}</p>
        <button
          v-if="!addingHost"
          type="button"
          class="inline-flex items-center gap-1 text-[11px] font-medium text-cirku-text hover:text-brand"
          @click="addingHost = true"
        >
          <Plus class="size-3" aria-hidden="true" /> Add host
        </button>
        <p class="text-[10.5px] text-cirku-muted">
          localhost, 127.0.0.1 and LAN addresses (192.168.x.x, 10.x.x.x) reach your own PC or
          network, so a dev server on http://localhost:3000 gets live readings. broker.cirku.local
          and api.cirku.local always stay on the built-in broker and mock.
        </p>
      </div>
    </template>

    <div class="space-y-1">
      <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Secrets</h4>
      <p class="text-[10.5px] text-cirku-muted">
        Write <code v-text="'{{NAME}}'" /> in a URL, header, body or MQTT login. The value stays in
        your OS keychain, never in the project file.
      </p>
      <ul class="space-y-1" data-testid="secret-list">
        <li
          v-for="name in secretNames"
          :key="name"
          data-testid="secret-row"
          class="flex items-center gap-1.5 rounded-md border border-cirku-border px-2 py-1"
        >
          <span class="shrink-0 font-mono text-[11px] text-cirku-text">{{ name }}</span>
          <input
            v-model="typed[name]"
            :type="shown[name] ? 'text' : 'password'"
            :aria-label="`Value of ${name}`"
            :placeholder="saved[name] ? '•••••• saved' : 'not set'"
            autocomplete="off"
            class="h-6 min-w-0 flex-1 rounded border border-cirku-border bg-cirku-panel px-1.5 font-mono text-[11px] text-cirku-text outline-none placeholder:text-cirku-muted focus:border-brand"
            @keydown.enter="saveSecret(name)"
            @blur="saveSecret(name)"
          />
          <button
            type="button"
            :aria-label="shown[name] ? `Hide ${name}` : `Show ${name}`"
            class="text-cirku-muted hover:text-cirku-text"
            @click="shown = { ...shown, [name]: !shown[name] }"
          >
            <EyeOff v-if="shown[name]" class="size-3.5" />
            <Eye v-else class="size-3.5" />
          </button>
          <button
            type="button"
            :aria-label="`Remove ${name}`"
            class="text-cirku-muted hover:text-cirku-text"
            @click="removeSecret(name)"
          >
            <X class="size-3" />
          </button>
        </li>
      </ul>
      <form v-if="addingSecret" class="flex items-center gap-1.5" @submit.prevent="addSecret">
        <input
          v-model="newName"
          type="text"
          aria-label="Secret name"
          placeholder="PLANT_API_KEY"
          class="h-6 w-28 rounded border border-cirku-border bg-cirku-panel px-1.5 font-mono text-[11px] text-cirku-text outline-none placeholder:text-cirku-muted focus:border-brand"
        />
        <input
          v-model="newValue"
          type="password"
          autocomplete="off"
          aria-label="Secret value"
          placeholder="value"
          class="h-6 min-w-0 flex-1 rounded border border-cirku-border bg-cirku-panel px-1.5 font-mono text-[11px] text-cirku-text outline-none placeholder:text-cirku-muted focus:border-brand"
        />
        <button
          type="submit"
          class="h-6 rounded border border-cirku-border px-2 text-[11px] text-cirku-text hover:bg-cirku-subtle"
        >
          Add
        </button>
      </form>
      <p v-if="secretError" role="alert" class="text-[10.5px] text-status-error">
        {{ secretError }}
      </p>
      <button
        v-if="!addingSecret"
        type="button"
        class="inline-flex items-center gap-1 text-[11px] font-medium text-cirku-text hover:text-brand"
        @click="addingSecret = true"
      >
        <Plus class="size-3" aria-hidden="true" /> Add secret
      </button>
    </div>
  </section>
</template>
