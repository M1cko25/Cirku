<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Eye, EyeOff, Loader2 } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAiSettingsStore } from '@/stores/aiSettings'
import { useMcpStore } from '@/stores/mcp'
import { useEditorStore } from '@/stores/editor'

/** Settings → AI (step 6.2, AI Assistant and MCP v1 section A). Bring your own key (ADR-055). */
const platform = usePlatform()
const ai = useAiSettingsStore()
const mcp = useMcpStore()
const editorStore = useEditorStore()

const GET_KEY_URL = 'https://console.anthropic.com/settings/keys'
const draft = ref('')
const reveal = ref(false)

const modelOptions = computed(() =>
  ai.models.length ? ai.models : [{ id: ai.model, displayName: ai.model }],
)

onMounted(() => void ai.refresh(platform))
watch(
  () => editorStore.settingsOpen,
  (open) => {
    if (!open) {
      // Never keep a pasted key around after the dialog closes.
      draft.value = ''
      reveal.value = false
    }
  },
)

async function onSave() {
  const key = draft.value
  draft.value = ''
  reveal.value = false
  await ai.saveKey(platform, key)
}
</script>

<template>
  <section class="flex-1 space-y-4 overflow-y-auto p-4" data-testid="settings-ai">
    <div>
      <h3 class="text-[13px] font-medium text-cirku-text">Provider</h3>
      <p class="mt-0.5 text-xs text-cirku-muted">Anthropic (Claude)</p>
    </div>

    <div
      v-if="!ai.hasKey"
      class="space-y-1.5 rounded-lg border border-cirku-border bg-cirku-subtle/40 p-3"
    >
      <p class="text-xs text-cirku-text">
        The assistant uses your own Anthropic API key. Cirku never sees it or pays for it.
      </p>
      <div class="flex items-center gap-3 text-xs">
        <button
          type="button"
          class="font-medium text-brand hover:underline"
          @click="void platform.openExternalUrl(GET_KEY_URL)"
        >
          Get a key
        </button>
        <span class="text-cirku-muted">
          Or
          <button
            type="button"
            class="font-medium text-brand hover:underline"
            data-testid="ai-connect-app"
            @click="mcp.openDialog()"
          >
            connect your own Claude app instead
          </button>
        </span>
      </div>
    </div>

    <div class="space-y-1.5">
      <label for="ai-key" class="text-[13px] font-medium text-cirku-text">API key</label>
      <p v-if="ai.hasKey" class="text-[11px] text-cirku-muted" data-testid="ai-key-saved">
        A key is saved in your computer's keychain.
      </p>
      <div class="flex items-center gap-1.5">
        <Input
          id="ai-key"
          v-model="draft"
          :type="reveal ? 'text' : 'password'"
          autocomplete="off"
          spellcheck="false"
          :placeholder="ai.hasKey ? 'Paste a new key to replace it' : 'Paste your key'"
          class="h-8 flex-1 font-mono text-xs"
        />
        <button
          type="button"
          :aria-label="reveal ? 'Hide key' : 'Show key'"
          class="inline-flex size-8 items-center justify-center rounded-md border border-cirku-border text-cirku-muted hover:bg-cirku-subtle"
          @click="reveal = !reveal"
        >
          <EyeOff v-if="reveal" class="size-3.5" />
          <Eye v-else class="size-3.5" />
        </button>
      </div>
      <div class="flex items-center gap-2">
        <Button
          size="sm"
          :disabled="!draft.trim()"
          data-testid="ai-save-key"
          @click="void onSave()"
        >
          Save key
        </Button>
        <Button
          v-if="ai.hasKey"
          size="sm"
          variant="outline"
          :disabled="ai.check.state === 'checking'"
          data-testid="ai-test-key"
          @click="void ai.testKey(platform)"
        >
          Test key
        </Button>
        <Button
          v-if="ai.hasKey"
          size="sm"
          variant="outline"
          class="text-status-error"
          data-testid="ai-remove-key"
          @click="void ai.removeKey(platform)"
        >
          Remove key
        </Button>
        <span
          v-if="ai.check.state === 'checking'"
          class="flex items-center gap-1 text-xs text-cirku-muted"
        >
          <Loader2 class="size-3 animate-spin" /> Checking…
        </span>
      </div>
      <p
        v-if="ai.check.state === 'ok'"
        class="text-xs font-medium text-emerald-600"
        role="status"
        data-testid="ai-check-ok"
      >
        {{ ai.check.text }}
      </p>
      <p
        v-else-if="ai.check.state === 'error'"
        class="text-xs text-status-error"
        role="alert"
        data-testid="ai-check-error"
      >
        {{ ai.check.text }}
      </p>
    </div>

    <div class="space-y-1.5">
      <label for="ai-model" class="text-[13px] font-medium text-cirku-text">Model</label>
      <select
        id="ai-model"
        :value="ai.model"
        :disabled="!ai.hasKey"
        class="h-8 w-full rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text disabled:opacity-60"
        @change="ai.setModel(($event.target as HTMLSelectElement).value)"
      >
        <option v-for="m in modelOptions" :key="m.id" :value="m.id">{{ m.displayName }}</option>
      </select>
      <p class="text-[11px] text-cirku-muted">Usage is billed to your own Anthropic account.</p>
    </div>

    <div class="space-y-1.5 border-t border-cirku-border pt-3">
      <h3 class="text-[13px] font-medium text-cirku-text">Your own AI app</h3>
      <p class="text-[11px] text-cirku-muted">
        Use Claude Desktop, Claude Code or another MCP app on this project, with your own
        subscription.
      </p>
      <Button
        size="sm"
        variant="outline"
        data-testid="ai-connect-app-button"
        @click="mcp.openDialog()"
      >
        Connect your own AI app
      </Button>
    </div>
  </section>
</template>
