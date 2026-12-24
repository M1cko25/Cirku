<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { usePlatform } from '@cirku/ui'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { isArduinoBoardPartId } from '@/services/compilerService'
import { piecesText } from '@/services/market/pieces'
import { isPiPartId } from '@/services/piFiles'
import { useMarketStore } from '@/stores/market'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

/** "Add to the open project, or open as a new project" (Marketplace v1, section B). */
const platform = usePlatform()
const market = useMarketStore()
const project = useProjectStore()
const sim = useSimulationStore()

const where = ref<'here' | 'new'>('here')
/** Board of the item → board of the project; missing = a new board. */
const boards = ref<Record<string, string>>({})
watch(
  () => market.adding,
  () => {
    where.value = 'here'
    boards.value = {}
  },
)

const about = computed(() => {
  const item = market.adding
  if (!item) return ''
  const text = piecesText(item.doc)
  if (item.kind === 'world') return `A world with ${text.world}`
  if (item.kind === 'code') return `Code, ${text.code}`
  return `A circuit with ${text.circuit}${item.doc.files.length ? `, and ${text.code} of code` : ''}`
})
const hint = computed(() =>
  market.adding?.kind === 'world'
    ? 'Its objects go into your room. Your light, weather and circuit stay as they are.'
    : market.adding?.kind === 'code'
      ? 'Choose which board gets it.'
      : 'It is placed beside your circuit. Nothing you made is changed.',
)
const targets = (python: boolean) =>
  project.parts.filter((p) => (python ? isPiPartId(p.partId) : isArduinoBoardPartId(p.partId)))

function confirm() {
  const item = market.adding
  if (!item) return
  if (where.value === 'here') market.addToProject(boards.value)
  else void market.openAsNew(platform, item.title, item.doc)
}
</script>

<template>
  <Dialog
    :open="market.adding !== null"
    @update:open="(open: boolean) => !open && (market.adding = null)"
  >
    <DialogContent class="border-cirku-border bg-cirku-panel sm:max-w-md" data-testid="market-add">
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold break-words text-cirku-text">
          Add {{ market.adding?.title }}
        </DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">{{ about }}</DialogDescription>
      </DialogHeader>

      <div class="flex flex-col gap-2.5">
        <label
          class="flex cursor-pointer items-start gap-2.5 rounded-lg border border-cirku-border px-3 py-2.5 has-checked:border-brand"
        >
          <input v-model="where" type="radio" value="here" class="mt-0.5 accent-brand" />
          <span class="min-w-0 text-[13px] text-cirku-text">
            <strong class="font-semibold">Add to {{ project.project.name }}</strong>
            <span class="block text-xs text-cirku-muted">{{ hint }}</span>
          </span>
        </label>
        <div
          v-if="market.adding?.kind === 'code' && where === 'here'"
          class="flex flex-col gap-2 pl-8"
        >
          <label
            v-for="s in market.codeBoards"
            :key="s.board.id"
            class="flex flex-col gap-1 text-xs text-cirku-muted"
          >
            Code of {{ s.board.name }}
            <select
              class="h-8 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
              :value="boards[s.board.id] ?? ''"
              @change="boards[s.board.id] = ($event.target as HTMLSelectElement).value"
            >
              <option value="">Add a new board with it</option>
              <option v-for="p in targets(s.python)" :key="p.id" :value="p.id">
                {{ s.python ? `Add the files to ${p.name}` : `Replace the code of ${p.name}` }}
              </option>
            </select>
          </label>
        </div>
        <label
          class="flex cursor-pointer items-start gap-2.5 rounded-lg border border-cirku-border px-3 py-2.5 has-checked:border-brand"
        >
          <input v-model="where" type="radio" value="new" class="mt-0.5 accent-brand" />
          <span class="text-[13px] text-cirku-text">
            <strong class="font-semibold">Open as a new project</strong>
            <span class="block text-xs text-cirku-muted">
              Cirku asks first if this project has unsaved changes.
            </span>
          </span>
        </label>
      </div>

      <p v-if="sim.isEditingLocked && where === 'here'" class="text-xs text-status-warn">
        Stop the simulation first.
      </p>
      <DialogFooter>
        <Button variant="outline" @click="market.adding = null">Cancel</Button>
        <Button
          :disabled="sim.isEditingLocked && where === 'here'"
          data-testid="market-add-confirm"
          @click="confirm"
        >
          {{ where === 'here' ? 'Add' : 'Open' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
