<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { usePlatform } from '@cirku/ui'
import { FileText, PanelRightClose, Send, Sparkles, Square, SquarePen, X } from '@lucide/vue'
import ChatMessage from '@/components/assistant/ChatMessage.vue'
import ConnectedAppCard from '@/components/assistant/ConnectedAppCard.vue'
import { Button } from '@/components/ui/button'
import { CHIP_LABELS } from '@/services/ai/contextBuilder'
import { readDroppedDatasheet } from '@/services/ai/datasheet'
import { useAiSettingsStore } from '@/stores/aiSettings'
import { useAssistantStore } from '@/stores/assistant'
import { useEditorStore } from '@/stores/editor'
import { useMcpStore } from '@/stores/mcp'
import type { ContextChipId } from '@/types/assistant'

/** The Assistant panel (steps 6.3, 6.4, 6.6): replaces the Inspector on the right while open. */
const platform = usePlatform()
const assistant = useAssistantStore()
const ai = useAiSettingsStore()
const editorStore = useEditorStore()
const mcp = useMcpStore()

const input = ref('')
const log = ref<HTMLElement | null>(null)
const ALL_CHIPS: ContextChipId[] = ['selection', 'wiring', 'serial', 'terminal', 'compile', 'code']
const missingChips = computed(() => ALL_CHIPS.filter((c) => !assistant.activeChips.includes(c)))

const EXAMPLES = [
  "Why isn't my LED blinking?",
  'Add a DHT22 to my ESP32 and print the temperature',
  'Explain this compile error',
]

const MODE_HINTS = {
  explain: 'Answers questions. Never changes your project.',
  suggest: 'Proposes changes. You choose what to apply.',
} as const

/** The built-in chat needs a key; without one the panel is about connecting an AI app. */
const chatReady = computed(() => ai.loaded && ai.hasKey)
const appConnected = computed(() => mcp.connections.length > 0)

void ai.refresh(platform)

watch(
  () => assistant.entries.map((e) => e.text.length + (e.proposal?.status ?? '')).join(),
  async () => {
    await nextTick()
    log.value?.scrollTo({ top: log.value.scrollHeight })
  },
)

async function submit(text = input.value) {
  if (!text.trim() && assistant.attachment) text = 'Make a part from this datasheet.'
  if (!text.trim() || assistant.busy) return
  input.value = ''
  await assistant.send(platform, text)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    void submit()
  }
}

const dropNotice = ref<string | null>(null)
const dragging = ref(false)

/** A PDF dropped on the input is read as a datasheet; a link is not fetched (step 6.8). */
async function onDrop(e: DragEvent) {
  dragging.value = false
  if (!e.dataTransfer) return
  const dropped = await readDroppedDatasheet({
    files: e.dataTransfer.files,
    getData: (type) => e.dataTransfer?.getData(type) ?? '',
  })
  if (dropped.kind === 'pdf') {
    assistant.attachDatasheet({ name: dropped.name, base64: dropped.base64 })
    dropNotice.value =
      assistant.mode === 'suggest' ? null : 'Switch to Suggest mode to make a part from it.'
  } else if (dropped.kind === 'link') {
    dropNotice.value =
      'Cirku does not open links. Paste the pin table or the text of the datasheet into the message instead.'
  } else {
    dropNotice.value = dropped.message
  }
}

function openAiSettings() {
  editorStore.setSettingsOpen(true, 'ai')
}
</script>

<template>
  <aside
    aria-label="Assistant"
    class="flex h-full w-full flex-col overflow-hidden border-l border-cirku-border bg-cirku-panel"
    data-testid="assistant-panel"
  >
    <header class="flex items-center gap-2 border-b border-cirku-border px-3 py-2">
      <Sparkles class="size-4 text-brand" />
      <div class="min-w-0 flex-1">
        <h2 class="text-sm font-semibold text-cirku-text">Assistant</h2>
        <p v-if="chatReady" class="truncate text-[10px] text-cirku-muted">{{ ai.modelName }}</p>
      </div>
      <button
        v-if="chatReady"
        type="button"
        aria-label="New chat"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text"
        data-testid="new-chat"
        @click="assistant.newChat()"
      >
        <SquarePen class="size-3.5" />
      </button>
      <button
        type="button"
        aria-label="Close assistant"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.toggleAssistant(false)"
      >
        <PanelRightClose class="size-3.5" />
      </button>
    </header>

    <!-- No key: the connected AI app, or the two ways to set one up. -->
    <div
      v-if="ai.loaded && !ai.hasKey"
      class="flex flex-1 flex-col overflow-y-auto"
      data-testid="assistant-no-key"
    >
      <template v-if="appConnected">
        <ConnectedAppCard />
        <p class="mt-auto border-t border-cirku-border p-3 text-[11px] text-cirku-muted">
          Want to chat in this panel instead?
          <button
            type="button"
            class="font-medium text-brand hover:underline"
            data-testid="assistant-add-key"
            @click="openAiSettings"
          >
            Add an API key
          </button>
        </p>
      </template>
      <div v-else class="space-y-3 p-3">
        <p class="text-xs text-cirku-muted">Choose how you want to use AI in Cirku.</p>
        <div class="space-y-2 rounded-lg border border-cirku-border p-3">
          <h3 class="text-[13px] font-semibold text-cirku-text">Use your own Claude app</h3>
          <p class="text-xs text-cirku-muted">
            Chat in Claude Desktop or Claude Code with the plan you already have. Changes appear
            here.
          </p>
          <Button
            size="sm"
            class="w-full"
            data-testid="assistant-connect-app"
            @click="mcp.openDialog()"
          >
            Connect your Claude app
          </Button>
          <p class="text-[11px] text-cirku-muted">
            Already set up? It shows here once you ask Claude to use Cirku.
          </p>
        </div>
        <div class="space-y-2 rounded-lg border border-cirku-border p-3">
          <h3 class="text-[13px] font-semibold text-cirku-text">Chat in this panel</h3>
          <p class="text-xs text-cirku-muted">
            Needs an Anthropic API key, which is paid separately from a Claude plan.
          </p>
          <Button
            size="sm"
            variant="outline"
            class="w-full"
            data-testid="assistant-add-key"
            @click="openAiSettings"
          >
            Add an API key
          </Button>
        </div>
      </div>
    </div>

    <template v-else-if="chatReady">
      <ConnectedAppCard v-if="appConnected" compact />
      <div class="border-b border-cirku-border px-3 py-1.5">
        <div class="flex items-center gap-1" role="group" aria-label="Mode">
          <button
            v-for="m in ['explain', 'suggest'] as const"
            :key="m"
            type="button"
            :aria-pressed="assistant.mode === m"
            :data-testid="`mode-${m}`"
            :class="[
              'h-6 rounded-full px-3 text-xs font-medium capitalize transition-colors',
              assistant.mode === m
                ? 'bg-brand text-white'
                : 'bg-cirku-subtle text-cirku-muted hover:text-cirku-text',
            ]"
            @click="assistant.setMode(m)"
          >
            {{ m }}
          </button>
        </div>
        <p class="mt-1 text-[11px] text-cirku-muted" data-testid="mode-hint">
          {{ MODE_HINTS[assistant.mode] }}
        </p>
      </div>
      <div ref="log" class="flex-1 space-y-2 overflow-y-auto p-3" data-testid="assistant-log">
        <div
          v-if="assistant.entries.length === 0"
          class="space-y-1.5 pt-4"
          data-testid="assistant-empty"
        >
          <p class="mb-2 text-xs text-cirku-muted">Ask about your circuit, or try:</p>
          <button
            v-for="example in EXAMPLES"
            :key="example"
            type="button"
            class="block w-full rounded-lg border border-cirku-border px-3 py-2 text-left text-xs text-cirku-text hover:bg-cirku-subtle"
            @click="void submit(example)"
          >
            {{ example }}
          </button>
        </div>
        <ChatMessage v-for="entry in assistant.entries" :key="entry.id" :entry="entry" />
      </div>

      <div class="border-t border-cirku-border p-2">
        <div class="mb-1.5 flex flex-wrap items-center gap-1" data-testid="context-chips">
          <span
            v-for="chip in assistant.activeChips"
            :key="chip"
            class="inline-flex items-center gap-1 rounded-full bg-cirku-subtle px-2 py-0.5 text-[10.5px] text-cirku-text"
          >
            {{ CHIP_LABELS[chip] }}
            <button
              type="button"
              :aria-label="`Remove ${CHIP_LABELS[chip]}`"
              class="text-cirku-muted hover:text-cirku-text"
              @click="assistant.removeChip(chip)"
            >
              <X class="size-3" />
            </button>
          </span>
          <select
            v-if="missingChips.length"
            aria-label="Add context"
            class="h-5 rounded-full border border-cirku-border bg-cirku-panel px-1 text-[10.5px] text-cirku-muted"
            @change="
              (e) => {
                const el = e.target as HTMLSelectElement
                if (el.value) assistant.addChip(el.value as ContextChipId)
                el.value = ''
              }
            "
          >
            <option value="">+ Add context</option>
            <option v-for="c in missingChips" :key="c" :value="c">{{ CHIP_LABELS[c] }}</option>
          </select>
        </div>
        <div v-if="assistant.attachment" class="mb-1.5" data-testid="datasheet-chip">
          <span
            class="inline-flex max-w-full items-center gap-1 rounded-full bg-cirku-subtle px-2 py-0.5 text-[10.5px] text-cirku-text"
          >
            <FileText class="size-3 shrink-0" />
            <span class="truncate">{{ assistant.attachment.name }}</span>
            <button
              type="button"
              aria-label="Remove datasheet"
              class="text-cirku-muted hover:text-cirku-text"
              @click="assistant.attachDatasheet(null)"
            >
              <X class="size-3" />
            </button>
          </span>
        </div>
        <p
          v-if="dropNotice"
          class="mb-1.5 text-[10.5px] text-cirku-muted"
          data-testid="drop-notice"
        >
          {{ dropNotice }}
        </p>
        <div class="flex items-end gap-1.5">
          <textarea
            v-model="input"
            rows="2"
            placeholder="Ask the assistant… (drop a PDF datasheet here)"
            :class="[
              'min-h-12 flex-1 resize-none rounded-md border bg-cirku-panel p-2 text-xs text-cirku-text outline-none focus:border-brand',
              dragging ? 'border-brand' : 'border-cirku-border',
            ]"
            data-testid="assistant-input"
            @keydown="onKey"
            @dragover.prevent="dragging = true"
            @dragleave="dragging = false"
            @drop.prevent="void onDrop($event)"
          />
          <Button
            v-if="assistant.busy"
            size="icon"
            variant="outline"
            aria-label="Stop"
            @click="assistant.cancel()"
          >
            <Square class="size-3.5" />
          </Button>
          <Button
            v-else
            size="icon"
            aria-label="Send"
            :disabled="!input.trim() && !assistant.attachment"
            data-testid="assistant-send"
            @click="void submit()"
          >
            <Send class="size-3.5" />
          </Button>
        </div>
      </div>
    </template>
  </aside>
</template>
