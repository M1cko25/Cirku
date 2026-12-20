<script setup lang="ts">
import { computed } from 'vue'
import { isPiPartId } from '@/services/piFiles'
import { useCompilerStore } from '@/stores/compiler'
import { useHardwareStore } from '@/stores/hardware'
import { useProjectStore } from '@/stores/project'
import { portDisplay } from '@/services/hardware/hardwareFormat'

/** Serial Monitor / Plotter source: simulated boards, then real ports (design note section C). */
const props = withDefaults(defineProps<{ simBoardId?: string | null; includePis?: boolean }>(), {
  simBoardId: null,
  includePis: true,
})

const hw = useHardwareStore()
const compilerStore = useCompilerStore()
const projectStore = useProjectStore()

const simBoards = computed(() => [
  ...compilerStore.arduinoBoards,
  ...(props.includePis ? projectStore.project.parts.filter((p) => isPiPartId(p.partId)) : []),
])

const realOptions = computed(() => {
  const list = hw.serialPorts.map((p) => ({ value: p.address, label: portDisplay(p) }))
  const current = hw.realPort
  if (current && !list.some((o) => o.value === current)) {
    list.push({ value: current, label: `${current} (not connected)` })
  }
  return list
})

const value = computed(() => {
  if (hw.serialSource.kind === 'real') return `real:${hw.serialSource.port}`
  const id = props.simBoardId ?? compilerStore.resolvedActiveBoard?.id
  return id ? `sim:${id}` : ''
})

function onChange(event: Event) {
  const v = (event.target as HTMLSelectElement).value
  if (v.startsWith('real:')) {
    void hw.showRealSerial(v.slice(5))
    return
  }
  if (v.startsWith('sim:')) {
    compilerStore.selectBoard(v.slice(4))
    void hw.selectSource({ kind: 'sim' })
  }
}
</script>

<template>
  <select
    :value="value"
    aria-label="Serial source"
    data-testid="serial-source"
    class="h-6 max-w-44 min-w-0 rounded border border-cirku-border bg-cirku-subtle/70 px-1.5 text-[11px] text-cirku-text outline-none focus:border-brand"
    @focus="hw.refreshPorts()"
    @change="onChange"
  >
    <option v-for="b in simBoards" :key="b.id" :value="`sim:${b.id}`">
      Simulated: {{ b.name }}
    </option>
    <option v-if="simBoards.length === 0" value="" disabled>No simulated board</option>
    <option v-if="realOptions.length > 0" disabled>──────────</option>
    <option v-for="o in realOptions" :key="o.value" :value="`real:${o.value}`">
      Real: {{ o.label }}
    </option>
  </select>
</template>
