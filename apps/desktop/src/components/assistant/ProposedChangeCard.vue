<script setup lang="ts">
import { computed, ref } from 'vue'
import { usePlatform } from '@cirku/ui'
import {
  Cable,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  SlidersHorizontal,
  Undo2,
  TriangleAlert,
  Wrench,
} from '@lucide/vue'
import { Button } from '@/components/ui/button'
import PartPreview from '@/components/assistant/PartPreview.vue'
import { useAssistantStore } from '@/stores/assistant'
import { useCustomPartDraftsStore } from '@/stores/customPartDrafts'
import type { ChatEntry, ProposedStep, StepKind } from '@/types/assistant'

/** The proposed change card of Suggest mode (steps 6.3, 6.4, 6.6). */
const props = defineProps<{ entry: ChatEntry }>()
const platform = usePlatform()
const assistant = useAssistantStore()
const openDiff = ref<string | null>(null)
const drafts = useCustomPartDraftsStore()

/** The part drafts this card is about, newest version, one preview each. */
const previewDrafts = computed(() => {
  const ids = new Set(
    props.entry.proposal?.steps.map((s) => s.partId).filter((id): id is string => !!id),
  )
  return [...ids].map((id) => drafts.get(id)).filter((d) => d !== null)
})

const ICONS: Record<StepKind, typeof Cpu> = {
  part: Cpu,
  wire: Cable,
  code: Code2,
  setting: SlidersHorizontal,
  other: Wrench,
}

function selectedCount(): number {
  return props.entry.proposal?.steps.filter((s) => s.selected).length ?? 0
}

function toggleDiff(step: ProposedStep) {
  openDiff.value = openDiff.value === step.id ? null : step.id
}
</script>

<template>
  <div
    v-if="entry.proposal"
    class="mt-2 rounded-lg border border-cirku-border bg-cirku-subtle/40"
    data-testid="change-card"
  >
    <div
      class="border-b border-cirku-border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-cirku-muted"
    >
      Proposed change
      <span v-if="entry.proposal.status === 'applied'" class="ml-1 text-emerald-600"
        >· Applied</span
      >
      <span v-else-if="entry.proposal.status === 'undone'" class="ml-1">· Undone</span>
      <span v-else-if="entry.proposal.status === 'discarded'" class="ml-1">· Discarded</span>
    </div>
    <PartPreview v-for="d in previewDrafts" :key="d.partId" :draft="d" />
    <ul class="divide-y divide-cirku-border">
      <li
        v-for="step in entry.proposal.steps"
        :key="step.id"
        class="px-3 py-1.5"
        data-testid="change-step"
      >
        <div class="flex items-center gap-2">
          <input
            v-if="entry.proposal.status === 'pending'"
            type="checkbox"
            :checked="step.selected"
            :disabled="step.locked"
            :aria-label="step.label"
            @change="assistant.toggleStep(entry.id, step.id)"
          />
          <Check
            v-else-if="entry.proposal.status === 'applied'"
            class="size-3.5 text-emerald-600"
          />
          <component :is="ICONS[step.kind]" class="size-3.5 shrink-0 text-cirku-muted" />
          <span
            :class="[
              'min-w-0 flex-1 truncate text-xs',
              entry.proposal.status === 'discarded'
                ? 'text-cirku-muted line-through'
                : 'text-cirku-text',
            ]"
          >
            {{ step.label }}
          </span>
          <button
            v-if="step.code"
            type="button"
            class="inline-flex items-center text-[11px] text-brand hover:underline"
            @click="toggleDiff(step)"
          >
            <component :is="openDiff === step.id ? ChevronDown : ChevronRight" class="size-3" />
            Diff
          </button>
        </div>
        <div
          v-if="step.code && openDiff === step.id"
          class="mt-1.5 grid grid-cols-2 gap-1.5"
          data-testid="code-diff"
        >
          <pre
            class="max-h-48 overflow-auto rounded bg-red-50 p-1.5 font-mono text-[10.5px] text-cirku-text"
            >{{ step.code.before || '(new file)' }}</pre>
          <pre
            class="max-h-48 overflow-auto rounded bg-emerald-50 p-1.5 font-mono text-[10.5px] text-cirku-text"
            >{{ step.code.after }}</pre>
        </div>
      </li>
    </ul>

    <div
      v-for="warning in entry.proposal.warnings"
      :key="warning.message"
      class="flex items-start gap-1.5 border-t border-cirku-border bg-amber-50 px-3 py-1.5 text-xs text-amber-800"
      data-testid="change-warning"
    >
      <TriangleAlert class="mt-0.5 size-3.5 shrink-0" />
      <span>{{ warning.message }}</span>
    </div>
    <p
      v-if="entry.proposal.error"
      class="border-t border-cirku-border px-3 py-1.5 text-xs text-status-error"
      role="alert"
    >
      {{ entry.proposal.error }}
    </p>

    <div class="flex items-center gap-1.5 border-t border-cirku-border px-3 py-2">
      <template v-if="entry.proposal.status === 'pending' || entry.proposal.status === 'applying'">
        <Button
          size="sm"
          :disabled="assistant.busy || entry.proposal.status === 'applying'"
          data-testid="apply-all"
          @click="void assistant.apply(platform, entry.id, true)"
        >
          Apply all
        </Button>
        <Button
          size="sm"
          variant="outline"
          :disabled="
            assistant.busy || selectedCount() === 0 || entry.proposal.status === 'applying'
          "
          data-testid="apply-selected"
          @click="void assistant.apply(platform, entry.id, false)"
        >
          Apply selected
        </Button>
        <Button size="sm" variant="ghost" @click="assistant.discard(entry.id)">Discard</Button>
      </template>
      <Button
        v-else-if="entry.proposal.status === 'applied'"
        size="sm"
        variant="outline"
        data-testid="undo-applied"
        @click="void assistant.undoApplied(platform, entry.id)"
      >
        <Undo2 class="size-3" /> Undo (Ctrl+Z)
      </Button>
    </div>
  </div>
</template>
