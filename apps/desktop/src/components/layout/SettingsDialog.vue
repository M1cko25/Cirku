<script setup lang="ts">
import CirkuLoader from '@/components/brand/CirkuLoader.vue'
import { computed, watch } from 'vue'
import {
  Check,
  CheckCircle2,
  Cpu,
  Download,
  Loader2,
  MonitorCog,
  ShieldCheck,
  Sparkles,
  Usb,
  RefreshCw,
  Trash2,
  UserRound,
  X,
} from '@lucide/vue'
import ManualLink from '@/components/common/ManualLink.vue'
import { MANUAL_PAGES } from '@/services/manual'
import { usePlatform, type BoardCoreId } from '@cirku/ui'
import HardwareSettingsSection from '@/components/hardware/HardwareSettingsSection.vue'
import AiSettingsSection from '@/components/assistant/AiSettingsSection.vue'
import AccountSettingsSection from '@/components/account/AccountSettingsSection.vue'
import { GRAPHICS_SETTING_OPTIONS } from '@/services/graphicsQuality'
import { canUpdate, formatDiskSize, isListedInSettings } from '@/services/toolchainService'
import { useCloudSyncStore } from '@/stores/cloudSync'
import { useCompilerStore } from '@/stores/compiler'
import { useEditorStore } from '@/stores/editor'
import { useGraphicsStore } from '@/stores/graphics'
import PrivacySwitches from '@/components/onboarding/PrivacySwitches.vue'
import { usePrivacyStore } from '@/stores/privacy'
import type { SettingsSection } from '@/types/layout'

const platform = usePlatform()
const editorStore = useEditorStore()
const compilerStore = useCompilerStore()
const graphicsStore = useGraphicsStore()
const privacyStore = usePrivacyStore()

/** Tabs of the Settings dialog: Compilers (Phase 2, step 2.10) and Graphics (step 3.10). */
const SECTIONS: readonly { id: SettingsSection; label: string }[] = [
  { id: 'compilers', label: 'Compilers' },
  { id: 'ai', label: 'AI' },
  { id: 'graphics', label: 'Graphics' },
  { id: 'hardware', label: 'Hardware' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'account', label: 'Account' },
]

watch(
  () => editorStore.settingsOpen,
  (open) => {
    if (open) {
      void compilerStore.refreshInstalledCores(platform)
    }
  },
)

/** The old arduino-cli ESP32 core only shows while installed, so it can be removed. */
const listedCores = computed(() => compilerStore.installedCores.filter(isListedInSettings))

const totalDiskBytes = computed(() =>
  compilerStore.installedCores.reduce((sum, c) => sum + (c.installed ? c.sizeBytes : 0), 0),
)

const cloudSync = useCloudSyncStore()
const accountStorageText = computed(() => cloudSync.storageText)

function close() {
  if (compilerStore.activeCoreActionId) return
  editorStore.setSettingsOpen(false)
}

async function onInstall(coreId: BoardCoreId) {
  await compilerStore.installCore(platform, coreId)
}

async function onUpdate(coreId: BoardCoreId) {
  await compilerStore.updateCore(platform, coreId)
}

async function onRemove(coreId: BoardCoreId) {
  await compilerStore.removeCore(platform, coreId)
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="editorStore.settingsOpen"
      class="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cirku-settings-title"
      @pointerdown.self="close"
    >
      <div
        class="flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-cirku-border bg-cirku-panel shadow-xl"
      >
        <!-- Header -->
        <div class="flex items-center justify-between border-b border-cirku-border px-4 py-3">
          <div class="flex items-center gap-3">
            <div class="flex items-center gap-2">
              <Cpu v-if="editorStore.settingsSection === 'compilers'" class="size-4 text-brand" />
              <Sparkles
                v-else-if="editorStore.settingsSection === 'ai'"
                class="size-4 text-brand"
              />
              <Usb
                v-else-if="editorStore.settingsSection === 'hardware'"
                class="size-4 text-brand"
              />
              <ShieldCheck
                v-else-if="editorStore.settingsSection === 'privacy'"
                class="size-4 text-brand"
              />
              <UserRound
                v-else-if="editorStore.settingsSection === 'account'"
                class="size-4 text-brand"
              />
              <MonitorCog v-else class="size-4 text-brand" />
              <h2 id="cirku-settings-title" class="text-sm font-semibold text-cirku-text">
                Settings
              </h2>
            </div>
            <div role="tablist" aria-label="Settings sections" class="flex items-center gap-1">
              <button
                v-for="section in SECTIONS"
                :key="section.id"
                type="button"
                role="tab"
                :aria-selected="editorStore.settingsSection === section.id"
                :data-testid="`settings-tab-${section.id}`"
                :class="[
                  'h-6 rounded-md px-2 text-xs font-medium transition-colors',
                  editorStore.settingsSection === section.id
                    ? 'bg-cirku-subtle text-cirku-text'
                    : 'text-cirku-muted hover:bg-cirku-subtle/60 hover:text-cirku-text',
                ]"
                @click="editorStore.setSettingsSection(section.id)"
              >
                {{ section.label }}
              </button>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close settings"
            :disabled="Boolean(compilerStore.activeCoreActionId)"
            class="inline-flex size-7 items-center justify-center rounded-md text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text disabled:opacity-40"
            @click="close"
          >
            <X class="size-4" />
          </button>
        </div>

        <!-- Body: Compilers -->
        <div
          v-if="editorStore.settingsSection === 'compilers'"
          class="flex-1 space-y-3 overflow-y-auto p-4"
        >
          <div
            class="flex items-center justify-between rounded-lg border border-cirku-border bg-cirku-subtle/40 px-3 py-2 text-xs"
          >
            <div class="flex items-center gap-2 text-cirku-text">
              <CheckCircle2
                v-if="compilerStore.toolchainStatus?.ready"
                class="size-3.5 text-emerald-600"
              />
              <span class="font-medium">
                {{
                  compilerStore.toolchainStatus?.ready
                    ? 'Local compiler ready · offline'
                    : 'Local compiler initializing'
                }}
              </span>
              <span
                v-if="compilerStore.toolchainStatus?.cliVersion"
                class="font-mono text-[11px] text-cirku-muted"
              >
                arduino-cli {{ compilerStore.toolchainStatus.cliVersion }}
              </span>
            </div>
            <span class="font-mono text-[11px] text-cirku-muted">
              Disk use: {{ formatDiskSize(totalDiskBytes) }}
            </span>
          </div>

          <div
            v-if="compilerStore.coreActionError"
            role="alert"
            class="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-status-error"
          >
            {{ compilerStore.coreActionError }}
            <ManualLink :path="MANUAL_PAGES.downloadFails" about="failed downloads" class="ml-1" />
          </div>

          <div
            v-if="compilerStore.activeCoreActionId && compilerStore.toolchainProgress"
            class="rounded-md border border-cirku-border bg-cirku-subtle/50 p-3"
          >
            <div class="flex items-center justify-between text-xs text-cirku-text">
              <span class="flex items-center gap-1.5 font-medium">
                <CirkuLoader :size="24" label="Downloading" />
                {{ compilerStore.toolchainProgress.message }}
              </span>
              <span class="font-mono text-[11px] text-cirku-muted">
                {{ compilerStore.toolchainProgress.percent }} %
              </span>
            </div>
            <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-cirku-border">
              <div
                class="h-full rounded-full bg-brand transition-all duration-150"
                :style="{ width: `${compilerStore.toolchainProgress.percent}%` }"
              />
            </div>
          </div>

          <div class="divide-y divide-cirku-border rounded-lg border border-cirku-border">
            <div
              v-for="core in listedCores"
              :key="core.id"
              class="flex items-center justify-between gap-3 px-3.5 py-3"
            >
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="text-xs font-semibold text-cirku-text">{{ core.name }}</span>
                  <span
                    v-if="core.bundled"
                    class="rounded bg-cirku-subtle px-1.5 py-0.5 text-[10px] font-medium text-cirku-muted"
                  >
                    Bundled
                  </span>
                  <span
                    v-if="core.installed && core.version"
                    class="font-mono text-[11px] text-cirku-muted"
                  >
                    v{{ core.version }}
                  </span>
                  <span v-else class="text-[11px] text-cirku-muted">Not installed</span>
                </div>
                <div class="mt-0.5 flex items-center gap-3 font-mono text-[11px] text-cirku-muted">
                  <span>{{ core.id }}</span>
                  <span v-if="core.installed">Disk: {{ formatDiskSize(core.sizeBytes) }}</span>
                  <span v-else>~{{ core.approxDownloadMb }} MB download</span>
                </div>
              </div>

              <div class="flex shrink-0 items-center gap-1.5">
                <template v-if="core.installed">
                  <button
                    v-if="canUpdate(core.id)"
                    type="button"
                    :disabled="Boolean(compilerStore.activeCoreActionId)"
                    class="inline-flex h-7 items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-[11px] font-medium text-cirku-text transition-colors hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:opacity-50"
                    @click="void onUpdate(core.id)"
                  >
                    <Loader2
                      v-if="compilerStore.activeCoreActionId === core.id"
                      class="size-3 animate-spin"
                    />
                    <RefreshCw v-else class="size-3 text-cirku-muted" />
                    <span>Update</span>
                  </button>
                  <button
                    type="button"
                    :disabled="Boolean(compilerStore.activeCoreActionId)"
                    class="inline-flex h-7 items-center gap-1 rounded-md border border-cirku-border bg-cirku-panel px-2.5 text-[11px] font-medium text-status-error transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                    @click="void onRemove(core.id)"
                  >
                    <Trash2 class="size-3" />
                    <span>Remove</span>
                  </button>
                </template>
                <button
                  v-else
                  type="button"
                  :disabled="Boolean(compilerStore.activeCoreActionId)"
                  class="inline-flex h-7 items-center gap-1 rounded-md bg-brand px-2.5 text-[11px] font-medium text-white transition-colors hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-50"
                  @click="void onInstall(core.id)"
                >
                  <Loader2
                    v-if="compilerStore.activeCoreActionId === core.id"
                    class="size-3 animate-spin"
                  />
                  <Download v-else class="size-3" />
                  <span>Install</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Body: AI (Phase 6, step 6.2) -->
        <AiSettingsSection v-else-if="editorStore.settingsSection === 'ai'" />

        <!-- Body: Hardware (Real Boards over USB, ADR-085) -->
        <HardwareSettingsSection v-else-if="editorStore.settingsSection === 'hardware'" />

        <!-- Body: Graphics (World and Custom Parts v1 F, ADR-027) -->
        <section
          v-else-if="editorStore.settingsSection === 'graphics'"
          aria-labelledby="settings-graphics-heading"
          class="flex-1 space-y-2 overflow-y-auto p-4"
        >
          <div class="flex items-baseline justify-between">
            <h3 id="settings-graphics-heading" class="text-[13px] font-medium text-cirku-text">
              Quality
            </h3>
            <span class="text-[11px] text-cirku-muted">Now: {{ graphicsStore.label }}</span>
          </div>
          <p class="text-[11px] text-cirku-muted">
            Changes how the 3D view looks and how fast it draws. It never changes simulation
            results.
          </p>

          <div role="radiogroup" aria-labelledby="settings-graphics-heading" class="space-y-1.5">
            <button
              v-for="option in GRAPHICS_SETTING_OPTIONS"
              :key="option.value"
              type="button"
              role="radio"
              :aria-checked="graphicsStore.setting === option.value"
              :data-testid="`graphics-${option.value}`"
              :class="[
                'flex w-full items-start gap-2.5 rounded-md border px-3 py-2 text-left transition-colors',
                graphicsStore.setting === option.value
                  ? 'border-brand bg-brand-subtle'
                  : 'border-cirku-border hover:bg-cirku-subtle',
              ]"
              @click="graphicsStore.setSetting(option.value)"
            >
              <span
                :class="[
                  'mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full border',
                  graphicsStore.setting === option.value
                    ? 'border-brand bg-brand text-white'
                    : 'border-cirku-border-strong',
                ]"
                aria-hidden="true"
              >
                <Check v-if="graphicsStore.setting === option.value" class="size-2.5" />
              </span>
              <span class="min-w-0">
                <span class="block text-xs font-medium text-cirku-text">
                  {{ option.label }}
                  <span v-if="option.value === 'auto'" class="font-normal text-cirku-muted">
                    (default)
                  </span>
                </span>
                <span class="block text-[11px] leading-snug text-cirku-muted">
                  {{ option.description }}
                </span>
              </span>
            </button>
          </div>
        </section>

        <!-- Body: Privacy (Phase 7 step 7.5, ADR-069) -->
        <section
          v-else-if="editorStore.settingsSection === 'privacy'"
          aria-labelledby="settings-privacy-heading"
          class="flex-1 space-y-3 overflow-y-auto p-4"
        >
          <h3 id="settings-privacy-heading" class="text-[13px] font-medium text-cirku-text">
            Help improve Cirku
          </h3>
          <p class="text-[11px] text-cirku-muted">
            Both are off until you turn them on. Nothing about your projects or code is ever sent.
          </p>
          <PrivacySwitches />
          <p v-if="!privacyStore.endpointsConfigured" class="text-[11px] text-cirku-muted">
            This build has no reporting address set, so nothing is sent even when these are on.
          </p>
        </section>

        <!-- Body: Account (Accounts and Cloud v1 A, step 4.2) -->
        <AccountSettingsSection v-else :storage-text="accountStorageText" />

        <!-- Footer -->
        <div
          class="flex items-center justify-end border-t border-cirku-border bg-cirku-subtle/30 px-4 py-2.5"
        >
          <button
            type="button"
            :disabled="Boolean(compilerStore.activeCoreActionId)"
            class="inline-flex h-7.5 items-center rounded-md border border-cirku-border bg-cirku-panel px-3 text-xs font-medium text-cirku-text transition-colors hover:bg-cirku-subtle disabled:opacity-50"
            @click="close"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
