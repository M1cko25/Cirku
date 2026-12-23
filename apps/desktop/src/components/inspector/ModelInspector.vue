<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Box, Lock, Route, SlidersHorizontal, Trash2, Unlock } from '@lucide/vue'
import {
  DEFAULT_BURN,
  movingModelIds,
  type ModelRole,
  type SceneModel,
} from '@cirku/project-format'
import { formatDimensionsMetres } from '@cirku/scene'
import { Separator } from '@/components/ui/separator'
import BurnSettings from '@/components/world/BurnSettings.vue'
import FireRunButtons from '@/components/world/FireRunButtons.vue'
import { fireReading } from '@/services/fireView'
import { focusMovingObject } from '@/services/movingObjectView'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

const props = defineProps<{
  model: SceneModel
}>()

const projectStore = useProjectStore()
const editorStore = useEditorStore()
const simStore = useSimulationStore()

const nameDraft = ref(props.model.name)

watch(
  () => [props.model.id, props.model.name] as const,
  ([, nextName]) => {
    nameDraft.value = nextName
  },
)

function commitName() {
  if (simStore.isEditingLocked) return
  const trimmed = nameDraft.value.trim()
  if (!trimmed || trimmed === props.model.name) {
    nameDraft.value = props.model.name
    return
  }
  projectStore.run('update_model', { id: props.model.id, name: trimmed })
}

function toggleLock() {
  if (simStore.isEditingLocked) return
  projectStore.run('update_model', { id: props.model.id, locked: !props.model.locked })
}

function setRole(role: ModelRole) {
  if (simStore.isEditingLocked) return
  projectStore.run('update_model', { id: props.model.id, role })
}

/** Fire spreads to obstacles and props, not to a room or a moving object. */
const burnPossible = computed(
  () =>
    props.model.role !== 'room' &&
    !movingModelIds(projectStore.project.environment.people).has(props.model.id),
)
const liveFire = computed(() =>
  simStore.isLive ? simStore.fireState?.items[props.model.id] : undefined,
)

function setBurn(burn: SceneModel['burn'] | null) {
  if (simStore.isEditingLocked) return
  projectStore.run('update_model', { id: props.model.id, burn })
}

/** Turn this model into a moving object that starts where it stands and drives 2 m forward. */
function makeItMove() {
  if (simStore.isEditingLocked) return
  const { position, rotation } = props.model.transform
  const [qx, qy, qz, qw] = rotation
  const yaw = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz))
  const cm = (v: number) => Math.round(v * 100) / 100
  const id = crypto.randomUUID()
  projectStore.run('add_moving_object', {
    id,
    kind: 'model',
    modelId: props.model.id,
    name: props.model.name,
    waypoints: [
      [...position],
      [cm(position[0] + Math.sin(yaw) * 2), position[1], cm(position[2] + Math.cos(yaw) * 2)],
    ],
  })
  editorStore.selectModel(null)
  editorStore.openMovingObject(id)
  focusMovingObject(id)
}

function removeCurrentModel() {
  if (simStore.isEditingLocked) return
  const id = props.model.id
  projectStore.run('remove_model', { id })
  editorStore.selectModel(null)
}
</script>

<template>
  <div class="space-y-4 p-3.5">
    <div class="flex items-start gap-2.5">
      <div
        class="flex size-10 shrink-0 items-center justify-center rounded-lg bg-cirku-subtle text-cirku-muted"
      >
        <Box class="size-5" />
      </div>
      <div class="min-w-0 flex-1 space-y-0.5">
        <input
          v-model="nameDraft"
          type="text"
          :disabled="simStore.isEditingLocked"
          aria-label="Model name"
          class="h-7 w-full rounded-md border border-transparent bg-transparent px-1.5 -ml-1.5 text-[14px] font-semibold text-cirku-text hover:border-cirku-border focus:border-brand focus:bg-cirku-panel focus:outline-none"
          @blur="commitName"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
        />
        <p class="truncate font-mono text-[11px] text-cirku-muted">
          {{ model.sourceFileName }} · {{ model.triangleCount.toLocaleString() }} tris
        </p>
      </div>
    </div>

    <Separator class="bg-cirku-border" />

    <section class="space-y-2 text-xs">
      <div class="flex items-center justify-between">
        <span class="text-cirku-muted">Dimensions</span>
        <span class="font-mono text-cirku-text">{{ formatDimensionsMetres(model.sizeM) }}</span>
      </div>

      <div class="flex items-center justify-between">
        <span class="text-cirku-muted">Role</span>
        <select
          :value="model.role"
          :disabled="simStore.isEditingLocked"
          aria-label="Model role"
          class="h-7 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs text-cirku-text"
          @change="setRole(($event.target as HTMLSelectElement).value as ModelRole)"
        >
          <option value="room">Room</option>
          <option value="obstacle">Obstacle</option>
          <option value="prop">Prop</option>
        </select>
      </div>

      <div class="flex items-center justify-between">
        <span class="text-cirku-muted">Position lock</span>
        <button
          type="button"
          :disabled="simStore.isEditingLocked"
          class="inline-flex h-7 items-center gap-1.5 rounded-md border border-cirku-border bg-cirku-panel px-2 text-xs font-medium text-cirku-text hover:bg-cirku-subtle"
          @click="toggleLock"
        >
          <Lock v-if="model.locked" class="size-3.5 text-brand" />
          <Unlock v-else class="size-3.5 text-cirku-muted" />
          <span>{{ model.locked ? 'Locked' : 'Unlocked' }}</span>
        </button>
      </div>
    </section>

    <Separator class="bg-cirku-border" />

    <template v-if="burnPossible">
      <section class="space-y-2.5" aria-label="Fire">
        <BurnSettings
          :can-burn="Boolean(model.burn)"
          :burn="model.burn ?? DEFAULT_BURN"
          :disabled="simStore.isEditingLocked"
          @can-burn="setBurn($event ? { ...DEFAULT_BURN } : null)"
          @burn="setBurn"
        />
        <template v-if="liveFire">
          <div class="flex items-center justify-between text-[11px]">
            <span class="text-cirku-muted">Now</span>
            <span class="font-mono text-cirku-text">{{ fireReading(liveFire) }}</span>
          </div>
          <FireRunButtons :item-id="model.id" kind="box" />
        </template>
      </section>
      <Separator class="bg-cirku-border" />
    </template>

    <div class="space-y-2">
      <button
        type="button"
        :disabled="simStore.isEditingLocked"
        class="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-brand px-3 text-xs font-medium text-white hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-50"
        @click="editorStore.openModelSetup(model.id)"
      >
        <SlidersHorizontal class="size-3.5" />
        <span>Set up model…</span>
      </button>

      <button
        type="button"
        :disabled="simStore.isEditingLocked"
        title="Let it follow a path while the simulation runs"
        class="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-cirku-border bg-cirku-panel px-3 text-xs font-medium text-cirku-text hover:bg-cirku-subtle disabled:cursor-not-allowed disabled:opacity-50"
        @click="makeItMove"
      >
        <Route class="size-3.5" />
        <span>Make it move</span>
      </button>

      <button
        type="button"
        :disabled="simStore.isEditingLocked"
        class="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-red-200 bg-red-50/70 px-3 text-xs font-medium text-status-error hover:bg-red-100/80 disabled:cursor-not-allowed disabled:opacity-50"
        @click="removeCurrentModel"
      >
        <Trash2 class="size-3.5" />
        <span>Delete model</span>
      </button>
    </div>
  </div>
</template>
