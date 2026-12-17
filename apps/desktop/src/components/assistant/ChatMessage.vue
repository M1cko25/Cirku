<script setup lang="ts">
import { computed } from 'vue'
import { Check, Copy } from '@lucide/vue'
import { ref } from 'vue'
import ProposedChangeCard from '@/components/assistant/ProposedChangeCard.vue'
import { parseMessage } from '@/services/ai/messageFormat'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import type { ChatEntry } from '@/types/assistant'

const props = defineProps<{ entry: ChatEntry }>()
const editorStore = useEditorStore()
const projectStore = useProjectStore()
const copied = ref<number | null>(null)

function findPart(name: string): string | null {
  const lower = name.toLowerCase()
  return (
    projectStore.project.parts.find((p) => p.id === name || p.name.toLowerCase() === lower)?.id ??
    null
  )
}

const blocks = computed(() => parseMessage(props.entry.text, findPart))

/** Selects the part and frames it in 3D. */
function showPart(partId: string) {
  editorStore.selectPart(partId)
  const part = projectStore.project.parts.find((p) => p.id === partId)
  if (part) editorStore.requestCameraFocus([...part.transform.position] as [number, number, number])
}

async function copy(text: string, index: number) {
  await navigator.clipboard?.writeText(text)
  copied.value = index
  window.setTimeout(() => (copied.value = null), 1500)
}
</script>

<template>
  <p v-if="entry.note" class="text-center text-[11px] text-cirku-muted">{{ entry.text }}</p>
  <div
    v-else
    :class="['flex', entry.role === 'user' ? 'justify-end' : 'justify-start']"
    data-testid="chat-message"
  >
    <div
      :class="[
        'max-w-[92%] min-w-0 rounded-lg px-3 py-2 text-xs leading-relaxed',
        entry.role === 'user' ? 'bg-brand text-white' : 'bg-cirku-subtle text-cirku-text',
      ]"
    >
      <template v-if="entry.role === 'user'">
        <span
          v-for="a in entry.attachments ?? []"
          :key="a.name"
          class="mb-1 block truncate rounded bg-white/20 px-1.5 py-0.5 text-[10.5px]"
          data-testid="message-attachment"
          >PDF · {{ a.name }}</span
        >
        {{ entry.text }}
      </template>
      <template v-else>
        <template v-for="(block, i) in blocks" :key="i">
          <p v-if="block.kind === 'prose'" class="whitespace-pre-wrap">
            <template v-for="(part, j) in block.parts" :key="j">
              <button
                v-if="part.kind === 'part'"
                type="button"
                class="rounded bg-brand-subtle px-1 font-mono text-brand hover:underline"
                @click="showPart(part.partId)"
              >
                {{ part.text }}
              </button>
              <code
                v-else-if="part.kind === 'code'"
                class="rounded bg-cirku-panel px-1 font-mono"
                >{{ part.text }}</code
              >
              <template v-else>{{ part.text }}</template>
            </template>
          </p>
          <div
            v-else
            class="my-1.5 overflow-hidden rounded border border-cirku-border bg-cirku-panel"
          >
            <div
              class="flex items-center justify-between border-b border-cirku-border px-2 py-0.5 text-[10px] text-cirku-muted"
            >
              <span>{{ block.language || 'code' }}</span>
              <button
                type="button"
                class="inline-flex items-center gap-1 hover:text-cirku-text"
                @click="void copy(block.text, i)"
              >
                <Check v-if="copied === i" class="size-3" />
                <Copy v-else class="size-3" />
                {{ copied === i ? 'Copied' : 'Copy' }}
              </button>
            </div>
            <pre class="overflow-x-auto p-2 font-mono text-[11px]">{{ block.text }}</pre>
          </div>
        </template>
        <span v-if="entry.streaming && !entry.text" class="text-cirku-muted">Thinking…</span>
        <p v-if="entry.error" class="mt-1 text-status-error" role="alert">{{ entry.error }}</p>
        <ProposedChangeCard :entry="entry" />
      </template>
    </div>
  </div>
</template>
