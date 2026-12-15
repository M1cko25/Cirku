<script setup lang="ts">
import { computed } from 'vue'
import { Separator } from '@/components/ui/separator'
import { useProjectStore } from '@/stores/project'

const projectStore = useProjectStore()

const environment = computed(() => projectStore.project.environment)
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
