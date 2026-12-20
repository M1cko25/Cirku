<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useProjectStore } from '@/stores/project'
import { useRealNetStore } from '@/stores/realNet'
import { useSimulationStore } from '@/stores/simulation'

/**
 * First-time prompt of the real-internet bridge (Real Network UI v1, section C). The simulation
 * keeps running while it is open; the firmware just sees a slow network.
 */
const realNet = useRealNetStore()
const projectStore = useProjectStore()
const simStore = useSimulationStore()

const uninstall = realNet.install()
onBeforeUnmount(uninstall)

// Stop = nobody is waiting any more.
watch(
  () => simStore.isLive,
  (live) => {
    if (!live) realNet.answer('block')
  },
)

const stationNames = computed(() => {
  const names = new Set<string>()
  for (const { req } of realNet.pending) {
    names.add(projectStore.project.parts.find((p) => p.id === req.stationId)?.name ?? req.stationId)
  }
  return [...names]
})
const title = computed(() => `${stationNames.value.join(', ')} wants to reach the internet`)
const hosts = computed(() => {
  const seen = new Set<string>()
  return realNet.pending.map((p) => p.req).filter((r) => !seen.has(r.host) && seen.add(r.host))
})
</script>

<template>
  <Dialog
    :open="realNet.pending.length > 0"
    @update:open="(o: boolean) => !o && realNet.answer('block')"
  >
    <DialogContent
      class="border-cirku-border bg-cirku-panel sm:max-w-md"
      data-testid="real-net-prompt"
    >
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">{{ title }}</DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          The simulation keeps running while you decide. Block: the firmware gets “connection
          refused”. Allow once lasts until you press Stop.
        </DialogDescription>
      </DialogHeader>
      <ul class="space-y-1" data-testid="real-net-hosts">
        <li
          v-for="r in hosts"
          :key="r.host"
          class="flex items-center justify-between rounded-md border border-cirku-border px-2 py-1 text-xs"
        >
          <span class="font-mono text-cirku-text">{{ r.host }}</span>
          <span class="text-cirku-muted">({{ r.kind }})</span>
        </li>
      </ul>
      <DialogFooter class="gap-2 sm:justify-end">
        <Button variant="outline" size="sm" @click="realNet.answer('block')">Block</Button>
        <Button variant="outline" size="sm" @click="realNet.answer('once')">Allow once</Button>
        <Button size="sm" autofocus @click="realNet.answer('always')">
          Always for this project
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
