<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ChevronDown } from '@lucide/vue'
import { formatAgo } from '@/services/mcpConfig'
import { ACTIVITY_STATUS_TEXT, activityLabel, connectedNames } from '@/services/mcpActivity'
import { useMcpStore } from '@/stores/mcp'

/**
 * Says which AI app is connected, what it may do and what it did last. `compact` is one line that
 * opens on click, for above the built-in chat.
 */
const props = defineProps<{ compact?: boolean }>()
const mcp = useMcpStore()

const names = computed(() => connectedNames(mcp.connections))
const verb = computed(() => (names.value.includes(' and ') ? 'are' : 'is'))
const expanded = ref(false)
const showDetails = computed(() => !props.compact || expanded.value)

// Relative times tick while the card is on screen.
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | undefined
onMounted(() => (ticker = setInterval(() => (now.value = Date.now()), 1000)))
onBeforeUnmount(() => clearInterval(ticker))
</script>

<template>
  <section
    aria-label="Connected AI app"
    :class="props.compact ? 'border-b border-cirku-border px-3 py-2' : 'space-y-4 p-3'"
    data-testid="connected-app"
  >
    <button
      v-if="props.compact"
      type="button"
      class="flex w-full items-center gap-2 text-left text-xs text-cirku-text"
      :aria-expanded="expanded"
      data-testid="connected-app-toggle"
      @click="expanded = !expanded"
    >
      <span class="size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
      <span class="min-w-0 flex-1 truncate">{{ names }} {{ verb }} also connected</span>
      <ChevronDown :class="['size-3.5 shrink-0 text-cirku-muted', expanded ? 'rotate-180' : '']" />
    </button>

    <div v-else class="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3">
      <p class="flex items-start gap-2 text-[13px] font-semibold text-cirku-text">
        <span class="mt-1.5 size-2 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
        {{ names }} {{ verb }} connected
      </p>
      <p class="mt-1 pl-4 text-xs text-cirku-muted">Chat there, and changes appear here.</p>
    </div>

    <div v-if="showDetails" :class="['space-y-4', props.compact ? 'pt-3 pb-1' : '']">
      <div class="space-y-1.5">
        <h3 class="text-xs font-medium text-cirku-text">What it can do</h3>
        <div class="flex rounded-lg bg-cirku-subtle p-0.5" role="group" aria-label="Access">
          <button
            v-for="a in ['read', 'read-write'] as const"
            :key="a"
            type="button"
            :aria-pressed="mcp.access === a"
            :data-testid="`connected-app-${a}`"
            :class="[
              'h-7 flex-1 rounded-md text-xs font-medium transition-colors',
              mcp.access === a
                ? 'bg-cirku-panel text-cirku-text shadow-sm'
                : 'text-cirku-muted hover:text-cirku-text',
            ]"
            @click="mcp.setAccess(a)"
          >
            {{ a === 'read' ? 'Read only' : 'Read and write' }}
          </button>
        </div>
        <p class="text-[11px] text-cirku-muted" data-testid="connected-app-access-hint">
          {{
            mcp.access === 'read'
              ? 'It can look at your project and run it, but not change it.'
              : 'It can also add parts, wires and code. You can undo each change.'
          }}
        </p>
      </div>

      <div class="space-y-1.5">
        <h3 class="text-xs font-medium text-cirku-text">Latest activity</h3>
        <ul v-if="mcp.log.length" class="space-y-1" data-testid="connected-app-log">
          <li
            v-for="(a, i) in mcp.log.slice(0, 5)"
            :key="`${a.time}-${i}`"
            class="flex items-baseline justify-between gap-2 text-xs"
          >
            <span :class="a.status === 'ok' ? 'text-cirku-text' : 'text-status-error'">
              {{ activityLabel(a.tool)
              }}<template v-if="ACTIVITY_STATUS_TEXT[a.status]">
                · {{ ACTIVITY_STATUS_TEXT[a.status] }}</template
              >
            </span>
            <span class="shrink-0 text-[11px] text-cirku-muted">{{ formatAgo(a.time, now) }}</span>
          </li>
        </ul>
        <p v-else class="text-[11px] text-cirku-muted">
          Nothing yet. Try asking it: “Use Cirku to add an Arduino Uno and a blinking LED, then run
          it.”
        </p>
      </div>

      <button
        type="button"
        class="text-xs font-medium text-brand hover:underline"
        data-testid="connected-app-settings"
        @click="mcp.openDialog()"
      >
        Connection settings
      </button>
    </div>
  </section>
</template>
