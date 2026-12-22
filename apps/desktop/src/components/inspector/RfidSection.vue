<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatRfidUid, parseRfidUid, RFID_CARD_PART_IDS, RFID_READER_PART_ID } from '@cirku/parts'
import type { PartInstance } from '@cirku/project-format'
import LiveReadingTile from '@/components/inspector/LiveReadingTile.vue'
import { Switch } from '@/components/ui/switch'
import { getCatalogPart } from '@/services/partsCatalog'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

/**
 * RFID cards and readers (RFID, Gas and IR UI v1): the UID of a card, Tap card and Hold on reader
 * while running, and what the selected reader sees.
 */
const props = defineProps<{ part: PartInstance }>()

const projectStore = useProjectStore()
const simStore = useSimulationStore()

const isCard = computed(() => RFID_CARD_PART_IDS.has(props.part.partId))
const readers = computed(() =>
  projectStore.project.parts.filter((p) => p.partId === RFID_READER_PART_ID),
)

// ---------------------------------------------------------------- UID

const savedUid = computed(() => {
  const uid = props.part.properties.uid ?? getCatalogPart(props.part.partId)?.properties.uid
  return typeof uid === 'string' ? uid : ''
})
const uidDraft = ref(savedUid.value)
const uidInvalid = computed(() => parseRfidUid(uidDraft.value) === null)
watch([() => props.part.id, savedUid], () => {
  uidDraft.value = savedUid.value
})

/** Saves a good UID; a bad one stays in the box with its note and is not saved. */
function commitUid() {
  const bytes = parseRfidUid(uidDraft.value)
  if (!bytes || simStore.isEditingLocked) return
  const value = formatRfidUid(bytes)
  uidDraft.value = value
  if (value === savedUid.value) return
  projectStore.run('set_part_property', { id: props.part.id, key: 'uid', value })
}

// ---------------------------------------------------------------- tap and hold

const hold = computed(() => simStore.getRfidHold(props.part.id))
const pickedReaderId = ref<string | null>(null)
const readerId = computed(() => {
  const wanted = hold.value?.readerId ?? pickedReaderId.value
  return readers.value.find((r) => r.id === wanted)?.id ?? readers.value[0]?.id ?? null
})
const canTap = computed(() => simStore.isLive && readerId.value !== null)

function onReader(event: Event) {
  pickedReaderId.value = (event.target as HTMLSelectElement).value
  if (hold.value && !hold.value.tapping) setHeld(true, pickedReaderId.value)
}

function tap() {
  if (canTap.value) {
    void simStore.setRfidCard(props.part.id, { kind: 'tap', readerId: readerId.value! })
  }
}

function setHeld(on: boolean, reader = readerId.value) {
  if (!on) void simStore.setRfidCard(props.part.id, { kind: 'release' })
  else if (reader) void simStore.setRfidCard(props.part.id, { kind: 'hold', readerId: reader })
}

// ---------------------------------------------------------------- reader

const readings = computed(
  () =>
    (
      simStore.partVisualByPartId[props.part.id] as
        { readings?: Record<string, unknown> } | undefined
    )?.readings,
)
const seenCard = computed(() => {
  if (readings.value?.powered !== true) return 'No power'
  const id = readings.value.cardId
  if (typeof id !== 'string') return 'No card'
  const name = projectStore.project.parts.find((p) => p.id === id)?.name ?? 'Card'
  return `${name}, ${String(readings.value.cardUid)}`
})
const cardSeen = computed(() => typeof readings.value?.cardId === 'string')
</script>

<template>
  <section class="space-y-2.5" aria-label="RFID">
    <h3 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">RFID</h3>

    <template v-if="isCard">
      <label class="flex items-center justify-between gap-2 text-xs text-cirku-text">
        <span>UID</span>
        <input
          v-model="uidDraft"
          type="text"
          spellcheck="false"
          aria-label="Card UID"
          :aria-invalid="uidInvalid"
          :disabled="simStore.isEditingLocked"
          :title="simStore.isEditingLocked ? 'Stop the simulation to edit' : undefined"
          :class="[
            'h-7 w-[170px] shrink-0 rounded-md border bg-cirku-panel px-2 text-right font-mono text-xs transition-colors outline-none disabled:cursor-not-allowed disabled:opacity-60',
            uidInvalid
              ? 'border-status-error text-status-error focus:ring-2 focus:ring-status-error/20'
              : 'border-cirku-border text-cirku-text focus:border-brand focus:ring-2 focus:ring-brand/15',
          ]"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @keydown.esc.prevent="uidDraft = savedUid"
          @blur="commitUid"
        />
      </label>
      <p v-if="uidInvalid" role="alert" class="text-[11px] text-status-error">
        A UID is 4 or 7 bytes in hex, such as DE AD BE EF.
      </p>

      <p v-if="readers.length === 0" class="text-[11px] text-cirku-muted">
        Add an RC522 reader to tap this card on.
      </p>
      <template v-else>
        <label
          v-if="readers.length > 1"
          class="flex items-center justify-between gap-2 text-xs text-cirku-text"
        >
          <span>Reader</span>
          <select
            :value="readerId"
            aria-label="Reader"
            class="h-7 w-[170px] rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
            @change="onReader"
          >
            <option v-for="r in readers" :key="r.id" :value="r.id">{{ r.name }}</option>
          </select>
        </label>

        <button
          type="button"
          :disabled="!canTap"
          :class="[
            'inline-flex h-8 w-full items-center justify-center rounded-md border text-xs font-medium transition-colors select-none disabled:cursor-not-allowed disabled:opacity-45',
            hold?.tapping
              ? 'border-brand bg-brand text-white'
              : 'border-cirku-border bg-cirku-subtle text-cirku-text hover:bg-cirku-subtle/80',
          ]"
          @click="tap"
        >
          Tap card
        </button>
        <div class="flex items-center justify-between text-xs text-cirku-text">
          <span>Hold on reader</span>
          <Switch
            :model-value="hold !== null && !hold.tapping"
            :disabled="!canTap"
            aria-label="Hold on reader"
            @update:model-value="setHeld(Boolean($event))"
          />
        </div>
        <p class="text-[11px] text-cirku-muted">
          {{
            simStore.isLive
              ? 'You can also drag the card onto the reader in 3D.'
              : 'Run the simulation to tap the card.'
          }}
        </p>
      </template>
    </template>

    <LiveReadingTile
      v-else-if="simStore.isLive"
      label="Card"
      :value="seenCard"
      :accent="cardSeen ? 'active' : 'normal'"
    />
    <p v-else class="text-[11px] text-cirku-muted">Run the simulation to see the card here.</p>
  </section>
</template>
