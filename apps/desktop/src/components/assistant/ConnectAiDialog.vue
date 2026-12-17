<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Check, Copy, FolderOpen } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  claudeCodeCommand,
  claudeDesktopConfig,
  formatAgo,
  otherAppConfig,
  type McpTab,
} from '@/services/mcpConfig'
import { useMcpStore } from '@/stores/mcp'

/** "Connect an AI app" (AI Assistant and MCP v1, section D; step 6.5, ADR-060). */
const platform = usePlatform()
const mcp = useMcpStore()

const TABS: readonly { id: McpTab; label: string }[] = [
  { id: 'claude-desktop', label: 'Claude Desktop' },
  { id: 'claude-code', label: 'Claude Code' },
  { id: 'other', label: 'Other MCP app' },
]

const exe = computed(() => mcp.info?.exePath ?? '')
const snippet = computed(() => {
  if (!exe.value) return ''
  if (mcp.tab === 'claude-desktop') return claudeDesktopConfig(exe.value)
  if (mcp.tab === 'claude-code') return claudeCodeCommand(exe.value)
  return otherAppConfig(exe.value)
})

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
async function copy() {
  await navigator.clipboard?.writeText(snippet.value)
  copied.value = true
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = false), 1500)
}

// Relative times in the log tick while the dialog is open.
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
watch(
  () => mcp.dialogOpen,
  (open) => {
    clearInterval(ticker)
    if (open) {
      now.value = Date.now()
      ticker = setInterval(() => (now.value = Date.now()), 1000)
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearInterval(ticker)
  clearTimeout(copiedTimer)
})

const clientLabel = computed(() => {
  const named = mcp.connections.find((c) => c.client)
  return named?.client ?? 'AI app'
})

const STATUS_TEXT = {
  ok: '',
  error: 'failed',
  refused: 'refused (read only)',
  'rate-limited': 'rate limit hit',
} as const

// Shown under the buttons when "Open file location" fails, so the click never does nothing.
const revealError = ref('')
async function revealConfig() {
  revealError.value = ''
  try {
    await platform.mcpRevealClaudeConfig()
  } catch (e) {
    revealError.value = e instanceof Error ? e.message : String(e)
  }
}

function onOpenChange(open: boolean) {
  if (!open) {
    revealError.value = ''
    mcp.closeDialog()
  }
}
</script>

<template>
  <Dialog :open="mcp.dialogOpen" @update:open="onOpenChange">
    <DialogContent
      class="max-h-[90vh] gap-3 overflow-x-hidden overflow-y-auto border-cirku-border bg-cirku-panel sm:max-w-xl [&>*]:min-w-0"
      data-testid="connect-ai-dialog"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">
          Connect an AI app
        </DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          Let Claude Desktop, Claude Code or another MCP app work on the project open in this
          window. It runs on your PC; nothing goes through Cirku's servers.
        </DialogDescription>
      </DialogHeader>

      <p
        v-if="mcp.info && !mcp.info.running"
        class="rounded-md border border-amber-300 bg-amber-100 px-2.5 py-2 text-xs text-amber-950"
        role="alert"
        data-testid="mcp-not-running"
      >
        The local server could not start, so AI apps cannot connect. Restart Cirku and try again.
      </p>

      <div class="flex gap-1.5" role="tablist" aria-label="AI app">
        <button
          v-for="t in TABS"
          :key="t.id"
          type="button"
          role="tab"
          :aria-selected="mcp.tab === t.id"
          :data-testid="`mcp-tab-${t.id}`"
          :class="[
            'h-7 rounded-full px-3 text-xs font-medium transition-colors',
            mcp.tab === t.id
              ? 'bg-brand text-white'
              : 'bg-cirku-subtle text-cirku-muted hover:text-cirku-text',
          ]"
          @click="mcp.tab = t.id"
        >
          {{ t.label }}
        </button>
      </div>

      <ol class="list-decimal space-y-1 pl-5 text-xs text-cirku-text">
        <template v-if="mcp.tab === 'claude-desktop'">
          <li>
            In Claude Desktop open Settings → Developer → Edit Config. It opens
            <code class="font-mono text-[11px] break-all">claude_desktop_config.json</code>.
          </li>
          <li>
            Add this block (inside the file's braces, merged with any "mcpServers" already there).
          </li>
          <li>Save, then quit and reopen Claude Desktop. Cirku appears under its tools.</li>
        </template>
        <template v-else-if="mcp.tab === 'claude-code'">
          <li>Open a terminal.</li>
          <li>
            Run this command once. Claude Code then starts Cirku's connector when it needs it.
          </li>
          <li>
            In Claude Code, run <code class="font-mono text-[11px] break-all">/mcp</code> to check
            "cirku" is connected.
          </li>
        </template>
        <template v-else>
          <li>Add a new local (stdio) MCP server in your app.</li>
          <li>Give it this command and argument.</li>
          <li>Restart the app if it asks you to.</li>
        </template>
      </ol>

      <div class="space-y-1.5">
        <pre
          class="max-h-40 overflow-y-auto rounded-md border border-cirku-border bg-cirku-subtle/50 p-2.5 font-mono text-[11px] leading-relaxed break-all whitespace-pre-wrap text-cirku-text"
          data-testid="mcp-snippet"
          >{{ snippet || 'Loading…' }}</pre>
        <div class="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            :disabled="!snippet"
            data-testid="mcp-copy"
            @click="void copy()"
          >
            <Check v-if="copied" class="size-3.5" />
            <Copy v-else class="size-3.5" />
            {{ copied ? 'Copied' : 'Copy' }}
          </Button>
          <Button
            v-if="mcp.tab === 'claude-desktop'"
            size="sm"
            variant="outline"
            data-testid="mcp-open-config"
            @click="void revealConfig()"
          >
            <FolderOpen class="size-3.5" /> Open file location
          </Button>
        </div>
        <p
          v-if="revealError"
          class="text-[11px] text-status-error"
          role="alert"
          data-testid="mcp-open-config-error"
        >
          {{ revealError }}
        </p>
        <p v-if="mcp.info?.isDev" class="text-[11px] text-cirku-muted" data-testid="mcp-dev-note">
          This is a development build: the path above changes when it is rebuilt. An installed Cirku
          has a fixed path.
        </p>
      </div>

      <fieldset class="space-y-1.5">
        <legend class="text-[13px] font-medium text-cirku-text">Access</legend>
        <label class="flex cursor-pointer items-start gap-2 text-xs text-cirku-text">
          <input
            type="radio"
            name="mcp-access"
            value="read"
            class="mt-0.5"
            :checked="mcp.access === 'read'"
            data-testid="mcp-access-read"
            @change="mcp.setAccess('read')"
          />
          <span>
            <span class="font-medium">Read only</span>
            <span class="block text-cirku-muted"
              >Look at the project, run it and read results.</span
            >
          </span>
        </label>
        <label class="flex cursor-pointer items-start gap-2 text-xs text-cirku-text">
          <input
            type="radio"
            name="mcp-access"
            value="read-write"
            class="mt-0.5"
            :checked="mcp.access === 'read-write'"
            data-testid="mcp-access-write"
            @change="mcp.setAccess('read-write')"
          />
          <span>
            <span class="font-medium">Read and write</span>
            <span class="block text-cirku-muted">
              Also build parts and wiring and change code. Each change is one Undo step.
            </span>
          </span>
        </label>
      </fieldset>

      <div class="space-y-1.5 rounded-lg border border-cirku-border p-2.5" data-testid="mcp-status">
        <div class="flex items-center justify-between gap-2">
          <p class="flex items-center gap-2 text-xs">
            <span
              :class="[
                'size-2 rounded-full',
                mcp.connections.length ? 'bg-emerald-500' : 'bg-cirku-muted/50',
              ]"
              aria-hidden="true"
            />
            <span v-if="mcp.connections.length" class="font-medium text-cirku-text">
              Connected · {{ clientLabel }}
            </span>
            <span v-else class="text-cirku-muted">Not connected</span>
          </p>
          <Button
            v-if="mcp.connections.length"
            size="sm"
            variant="outline"
            data-testid="mcp-disconnect"
            @click="void mcp.disconnectAll(platform)"
          >
            Disconnect
          </Button>
        </div>
        <ul v-if="mcp.log.length" class="space-y-0.5 text-[11px]" data-testid="mcp-log">
          <li
            v-for="(a, i) in mcp.log"
            :key="`${a.time}-${i}`"
            :class="a.status === 'ok' ? 'text-cirku-muted' : 'text-status-error'"
          >
            <span class="font-mono">{{ a.tool }}</span>
            <span v-if="STATUS_TEXT[a.status]"> · {{ STATUS_TEXT[a.status] }}</span>
            · {{ formatAgo(a.time, now) }}
          </li>
        </ul>
        <p v-else class="text-[11px] text-cirku-muted">Tool calls from the AI app show up here.</p>
      </div>

      <p class="text-[11px] text-cirku-muted">
        Only the project open in this window is visible. Compile and run are rate-limited (6
        compiles and 20 runs a minute). Changes show in File → Versions as "AI (app name)".
      </p>
    </DialogContent>
  </Dialog>
</template>
