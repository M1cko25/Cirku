<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { PanelLeftClose, Plus, Search, X } from '@lucide/vue'
import { usePlatform } from '@cirku/ui'
import PartCard, { type CustomPartAction } from '@/components/parts/PartCard.vue'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { usePartDrag } from '@/composables/usePartDrag'
import { PART_FILTER_CHIPS, filterAndGroupParts, listCatalogParts } from '@/services/partsCatalog'
import { useAuthStore } from '@/stores/auth'
import { useCloudPartsStore } from '@/stores/cloudParts'
import { useCustomPartsStore } from '@/stores/customParts'
import { useEditorStore } from '@/stores/editor'
import { useMarketStore } from '@/stores/market'
import { usePartBuilderStore } from '@/stores/partBuilder'
import { useSimulationStore } from '@/stores/simulation'
import type { PartFilterChip } from '@/types/parts'

const platform = usePlatform()
const editorStore = useEditorStore()
const customParts = useCustomPartsStore()
const auth = useAuthStore()
const cloudParts = useCloudPartsStore()
const market = useMarketStore()

// Cloud visibility of my custom parts follows the signed-in user (step 4.9).
watch(
  () => auth.status,
  () => void cloudParts.refresh(platform),
  { immediate: true },
)
// Avatar menu "My parts (cloud)" shows the My parts filter.
watch(
  () => cloudParts.focusMyPartsSignal,
  () => {
    activeChip.value = 'mine'
    searchQuery.value = ''
  },
)

function partVisibility(partId: string, isCustom: boolean) {
  if (!isCustom || (auth.status !== 'signed-in' && auth.status !== 'signed-out')) return null
  return cloudParts.visibilityOf(partId)
}
const builder = usePartBuilderStore()
const simStore = useSimulationStore()
const { beginPartDrag } = usePartDrag()

function handleDragStart(partId: string, event: PointerEvent) {
  if (simStore.isEditingLocked) return
  beginPartDrag(partId, event)
}

function handleQuickPlace(partId: string) {
  if (simStore.isEditingLocked) return
  editorStore.requestQuickPlace(partId)
}

const allParts = computed(() => listCatalogParts())
const searchQuery = ref('')
const activeChip = ref<PartFilterChip>('all')
const searchInput = ref<HTMLInputElement | null>(null)

const groupedSections = computed(() =>
  filterAndGroupParts(allParts.value, activeChip.value, searchQuery.value),
)

const visibleCount = computed(() =>
  groupedSections.value.reduce((sum, section) => sum + section.parts.length, 0),
)

const actionError = ref<string | null>(null)

function onNewPart() {
  void builder.open({ kind: 'blank' })
}

async function onCustomAction(action: CustomPartAction, partId: string) {
  actionError.value = null
  if (action === 'edit') {
    actionError.value = await builder.open({ kind: 'edit', partId })
  } else if (action === 'duplicate') {
    if (!(await customParts.duplicate(platform, partId))) actionError.value = customParts.lastError
  } else if (action === 'export') {
    await customParts.exportPart(platform, partId)
    actionError.value = customParts.lastError
  } else if (action === 'publish') {
    market.openPublish(platform, partId)
  } else {
    pendingDelete.value = { id: partId, name: customParts.get(partId)?.pkg.manifest.name ?? partId }
  }
}

const pendingDelete = ref<{ id: string; name: string } | null>(null)

async function confirmDelete() {
  const target = pendingDelete.value
  pendingDelete.value = null
  if (target && !(await customParts.remove(platform, target.id))) {
    actionError.value = customParts.lastError
  }
}

watch(
  () => editorStore.partsSearchFocusTick,
  () => {
    nextTick(() => {
      searchInput.value?.focus()
      searchInput.value?.select()
    })
  },
)
</script>

<template>
  <aside aria-label="Parts library" class="flex h-full min-h-0 flex-col bg-cirku-panel select-none">
    <!-- Header -->
    <div class="flex shrink-0 items-center justify-between px-3 pt-3 pb-2">
      <div class="flex items-baseline gap-2">
        <h2 class="text-[14px] font-semibold text-cirku-text">Parts</h2>
        <span class="text-[11px] text-cirku-muted">{{ visibleCount }} parts</span>
      </div>
      <button
        type="button"
        aria-label="Collapse left panel"
        class="inline-flex size-6 items-center justify-center rounded text-cirku-muted transition-colors hover:bg-cirku-subtle hover:text-cirku-text"
        @click="editorStore.setLeftCollapsed(true)"
      >
        <PanelLeftClose class="size-3.5" />
      </button>
    </div>

    <!-- Search input -->
    <div class="shrink-0 px-3 pb-2.5">
      <div
        class="flex h-8 items-center gap-1.5 rounded-md border border-transparent bg-cirku-subtle px-2.5 transition-colors focus-within:border-brand focus-within:bg-cirku-panel focus-within:ring-2 focus-within:ring-brand/15"
      >
        <Search class="size-3.5 shrink-0 text-cirku-muted" />
        <input
          ref="searchInput"
          v-model="searchQuery"
          type="text"
          placeholder="Search parts"
          aria-label="Search parts"
          class="min-w-0 flex-1 bg-transparent text-xs text-cirku-text placeholder:text-cirku-muted focus:outline-none"
        />
        <button
          v-if="searchQuery"
          type="button"
          aria-label="Clear search"
          class="inline-flex size-4 items-center justify-center rounded text-cirku-muted hover:text-cirku-text"
          @click="searchQuery = ''"
        >
          <X class="size-3" />
        </button>
        <kbd
          v-else
          class="shrink-0 rounded border border-cirku-border bg-cirku-panel px-1 py-0.5 font-sans text-[10px] font-medium text-cirku-muted"
        >
          Ctrl K
        </kbd>
      </div>
    </div>

    <!-- Filter chips -->
    <div class="flex shrink-0 flex-wrap gap-1.5 border-b border-cirku-border px-3 pb-3">
      <button
        v-for="chip in PART_FILTER_CHIPS"
        :key="chip.key"
        type="button"
        :aria-pressed="activeChip === chip.key"
        :class="[
          'rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors',
          activeChip === chip.key
            ? 'bg-cirku-inverse text-white'
            : 'border border-cirku-border bg-cirku-panel text-cirku-muted hover:border-cirku-border-strong hover:text-cirku-text',
        ]"
        @click="activeChip = chip.key"
      >
        {{ chip.label }}
      </button>
    </div>

    <!-- Parts grid grouped by category -->
    <div class="min-h-0 flex-1 overflow-y-auto px-3 py-3">
      <p
        v-if="cloudParts.error"
        role="alert"
        class="mb-2 rounded-md bg-status-error/10 px-2 py-1.5 text-xs text-status-error"
      >
        {{ cloudParts.error }}
      </p>
      <p
        v-if="actionError"
        class="mb-2 rounded-md bg-status-error/10 px-2 py-1.5 text-xs text-status-error"
      >
        {{ actionError }}
      </p>
      <div v-if="groupedSections.length === 0" class="py-10 text-center text-xs text-cirku-muted">
        <template v-if="activeChip === 'mine' && !searchQuery.trim()"
          >No custom parts yet.</template
        >
        <template v-else>No parts match "{{ searchQuery.trim() }}".</template>
      </div>

      <div v-else class="space-y-4">
        <section v-for="section in groupedSections" :key="section.key" class="space-y-2">
          <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">
            {{ section.label }}
          </h3>
          <div class="grid grid-cols-2 gap-2">
            <PartCard
              v-for="part in section.parts"
              :key="part.id"
              :part="part"
              :dragging="editorStore.placing?.partId === part.id"
              :disabled="simStore.isEditingLocked"
              :visibility="partVisibility(part.id, Boolean(part.custom))"
              :upload-progress="cloudParts.progress[part.id] ?? null"
              :changed="cloudParts.isChanged(part.id)"
              :can-publish="market.available"
              @drag-start="handleDragStart"
              @quick-place="handleQuickPlace"
              @custom-action="onCustomAction"
              @set-visibility="(id, v) => void cloudParts.setVisibility(platform, id, v)"
              @upload-new-version="(id) => void cloudParts.uploadNewVersion(platform, id)"
            />
          </div>
        </section>
      </div>

      <button
        type="button"
        class="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-cirku-border-strong px-3 py-2 text-xs font-medium text-cirku-muted transition-colors hover:border-brand hover:text-brand"
        @click="onNewPart"
      >
        <Plus class="size-3.5" />
        New part
      </button>
    </div>

    <Dialog :open="pendingDelete !== null" @update:open="(open) => !open && (pendingDelete = null)">
      <DialogContent class="sm:max-w-md border-cirku-border bg-cirku-panel">
        <DialogHeader>
          <DialogTitle class="text-[15px] font-semibold text-cirku-text"
            >Delete custom part?</DialogTitle
          >
          <DialogDescription class="text-[13px] text-cirku-text">
            "{{ pendingDelete?.name }}" will be removed from this PC. Projects that use it keep
            their own copy.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter class="gap-2 sm:justify-end">
          <Button variant="outline" size="sm" @click="pendingDelete = null">Cancel</Button>
          <Button size="sm" @click="void confirmDelete()">Delete</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </aside>
</template>
