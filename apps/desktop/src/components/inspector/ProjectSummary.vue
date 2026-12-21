<script setup lang="ts">
import { computed } from 'vue'
import { Separator } from '@/components/ui/separator'
import { buildProjectNetsSummary } from '@/services/wireService'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()
const editorStore = useEditorStore()

const environment = computed(() => projectStore.project.environment)
const nets = computed(() => buildProjectNetsSummary(projectStore.circuit))
</script>

<template>
  <div class="space-y-4 p-3.5">
    <!-- Project summary -->
    <section class="space-y-2.5">
      <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Project</h3>

      <dl class="space-y-2 text-xs">
        <div class="flex items-center justify-between gap-2">
          <dt class="text-cirku-muted">Name</dt>
          <dd class="truncate font-medium text-cirku-text">{{ projectStore.project.name }}</dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="text-cirku-muted">Parts</dt>
          <dd class="font-mono text-cirku-text">{{ projectStore.project.parts.length }}</dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="text-cirku-muted">Wires</dt>
          <dd class="font-mono text-cirku-text">{{ projectStore.project.wires.length }}</dd>
        </div>
      </dl>
    </section>

    <Separator class="bg-cirku-border" />

    <!-- Nets list (2.4) -->
    <section class="space-y-2.5">
      <div class="flex items-center justify-between">
        <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Nets</h3>
        <span class="font-mono text-[10px] text-cirku-muted">{{ nets.length }}</span>
      </div>

      <p v-if="nets.length === 0" class="text-xs text-cirku-muted">
        No wires yet. Press <kbd class="rounded bg-cirku-subtle px-1 font-mono text-[11px]">W</kbd>
        to draw a wire.
      </p>

      <ul v-else class="space-y-1" role="list" aria-label="Nets list">
        <li v-for="net in nets" :key="net.id">
          <button
            type="button"
            :aria-pressed="editorStore.highlightedNetId === net.id"
            :class="[
              'flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors',
              editorStore.highlightedNetId === net.id
                ? 'bg-brand-subtle text-cirku-text ring-1 ring-brand/40'
                : 'hover:bg-cirku-subtle',
            ]"
            @click="editorStore.toggleHighlightNet(net.id)"
          >
            <span class="flex min-w-0 items-center gap-2">
              <span
                class="size-2 shrink-0 rounded-full border border-black/15"
                :style="{ backgroundColor: net.color }"
                aria-hidden="true"
              />
              <span class="truncate font-mono text-[11px] font-medium text-cirku-text">
                {{ net.name }}
              </span>
            </span>
            <span class="shrink-0 font-mono text-[11px] text-cirku-muted">
              {{ net.pinCount }} {{ net.pinCount === 1 ? 'pin' : 'pins' }}
              <span v-if="net.isOpen" class="ml-1 font-sans font-medium text-status-warn">
                · open
              </span>
            </span>
          </button>
        </li>
      </ul>
    </section>

    <Separator class="bg-cirku-border" />

    <!-- Room environment (read-only until Phase 3) -->
    <section class="space-y-2.5">
      <div class="flex items-center justify-between">
        <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
          Room environment
        </h3>
        <span class="rounded bg-cirku-subtle px-1.5 py-0.5 text-[10px] text-cirku-muted">
          Read-only
        </span>
      </div>

      <dl class="space-y-2 text-xs">
        <div class="flex items-center justify-between gap-2">
          <dt class="text-cirku-muted">Temperature</dt>
          <dd
            class="rounded-md border border-cirku-border bg-cirku-subtle/70 px-2 py-0.5 font-mono text-cirku-text"
          >
            {{ environment.temperatureC }} °C
          </dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="text-cirku-muted">Humidity</dt>
          <dd
            class="rounded-md border border-cirku-border bg-cirku-subtle/70 px-2 py-0.5 font-mono text-cirku-text"
          >
            {{ environment.humidityPct }} %
          </dd>
        </div>
        <div class="flex items-center justify-between gap-2">
          <dt class="text-cirku-muted">Light</dt>
          <dd
            class="rounded-md border border-cirku-border bg-cirku-subtle/70 px-2 py-0.5 font-mono text-cirku-text"
          >
            {{ environment.lightLux }} lux
          </dd>
        </div>
      </dl>
    </section>
  </div>
</template>
