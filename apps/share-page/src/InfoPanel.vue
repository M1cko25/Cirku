<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { highlightLines } from './highlight'
import type { ViewerPart, ViewerProject } from './viewModel'

export type PanelTab = 'part' | 'code' | 'wiring'

const props = defineProps<{
  project: ViewerProject
  selectedPart: ViewerPart | null
  tab: PanelTab
  /** No 3D (no WebGL): there is nothing to tap, so the Part tab is hidden. */
  no3d?: boolean
  pinnedWireId: string | null
}>()

const emit = defineEmits<{
  'update:tab': [tab: PanelTab]
  'hover-wire': [id: string | null]
  'pin-wire': [id: string | null]
}>()

const tabs = computed(() =>
  (
    [
      { id: 'part', label: 'Part' },
      { id: 'code', label: 'Code' },
      { id: 'wiring', label: 'Wiring' },
    ] as const
  ).filter((t) => !(props.no3d && t.id === 'part')),
)

// --- Code tab ---
const boardId = ref(props.project.boards[0]?.deviceId ?? '')
const fileIndex = ref(0)
const board = computed(() => props.project.boards.find((b) => b.deviceId === boardId.value))
const file = computed(() => board.value?.files[fileIndex.value] ?? board.value?.files[0])
const lines = computed(() =>
  file.value ? highlightLines(file.value.content, board.value!.language) : [],
)
watch(boardId, () => (fileIndex.value = 0))

const codeCopied = ref(false)
let codeTimer: ReturnType<typeof setTimeout> | undefined
async function copyCode() {
  if (!file.value) return
  try {
    await navigator.clipboard.writeText(file.value.content)
    codeCopied.value = true
    clearTimeout(codeTimer)
    codeTimer = setTimeout(() => (codeCopied.value = false), 2000)
  } catch {
    // Clipboard blocked: the code is selectable, so it can still be copied by hand.
  }
}

// --- Wiring tab ---
function togglePin(id: string) {
  emit('pin-wire', props.pinnedWireId === id ? null : id)
}
</script>

<template>
  <div class="panel">
    <div class="tabs" role="tablist">
      <button
        v-for="t in tabs"
        :id="`tab-${t.id}`"
        :key="t.id"
        type="button"
        role="tab"
        :aria-selected="tab === t.id"
        :aria-controls="`pane-${t.id}`"
        :class="{ active: tab === t.id }"
        @click="emit('update:tab', t.id)"
      >
        {{ t.label }}
      </button>
    </div>

    <section
      v-if="tab === 'part'"
      id="pane-part"
      class="pane"
      role="tabpanel"
      aria-labelledby="tab-part"
    >
      <p v-if="!selectedPart" class="muted empty">Tap a part to see it</p>
      <template v-else>
        <div class="part-head">
          <img
            v-if="selectedPart.thumbnailUrl"
            :src="selectedPart.thumbnailUrl"
            alt=""
            class="part-thumb"
          />
          <div>
            <h2>{{ selectedPart.name }}</h2>
            <p class="muted">{{ selectedPart.typeName }}</p>
          </div>
        </div>
        <p v-if="selectedPart.custom" class="note">
          Custom part. The viewer shows it as a box; open the project in Cirku to see its model.
        </p>
        <a
          v-if="selectedPart.datasheet"
          class="datasheet"
          :href="selectedPart.datasheet"
          target="_blank"
          rel="noopener noreferrer"
          >Datasheet</a
        >
        <table v-if="selectedPart.pins.length" class="pins">
          <thead>
            <tr>
              <th>Pin</th>
              <th>Connected to</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="pin in selectedPart.pins" :key="pin.id">
              <td>{{ pin.label }}</td>
              <td :class="{ muted: pin.connectedTo.length === 0 }">
                {{ pin.connectedTo.length ? pin.connectedTo.join(', ') : 'nothing' }}
              </td>
            </tr>
          </tbody>
        </table>
        <p v-else class="muted">No wires on this part.</p>
      </template>
    </section>

    <section
      v-else-if="tab === 'code'"
      id="pane-code"
      class="pane code-pane"
      role="tabpanel"
      aria-labelledby="tab-code"
    >
      <p v-if="project.boards.length === 0 || !board" class="muted empty">
        This project has no code.
      </p>
      <template v-else>
        <div class="code-toolbar">
          <select
            v-if="project.boards.length > 1"
            v-model="boardId"
            aria-label="Board"
            class="select"
          >
            <option v-for="b in project.boards" :key="b.deviceId" :value="b.deviceId">
              {{ b.name }} · {{ b.languageLabel }}
            </option>
          </select>
          <span v-else class="muted">{{ board.name }} · {{ board.languageLabel }}</span>
          <button type="button" class="button small" :disabled="!file" @click="copyCode">
            {{ codeCopied ? 'Copied' : 'Copy code' }}
          </button>
        </div>
        <div v-if="board.files.length > 1" class="file-tabs">
          <button
            v-for="(f, i) in board.files"
            :key="f.path"
            type="button"
            :class="{ active: i === fileIndex }"
            @click="fileIndex = i"
          >
            {{ f.name }}
          </button>
        </div>
        <p v-if="!file" class="muted empty">The main file of this board is not in the share.</p>
        <div
          v-else
          class="code"
          role="region"
          tabindex="0"
          :aria-label="`${file.name} (read-only)`"
        >
          <div v-for="(tokens, i) in lines" :key="i" class="line">
            <span class="ln">{{ i + 1 }}</span>
            <span class="src"
              ><span v-for="(t, j) in tokens" :key="j" :class="`tok-${t.kind}`">{{
                t.text
              }}</span></span
            >
          </div>
        </div>
      </template>
    </section>

    <section v-else id="pane-wiring" class="pane" role="tabpanel" aria-labelledby="tab-wiring">
      <p v-if="project.wires.length === 0" class="muted empty">This project has no wires.</p>
      <ul v-else class="wires">
        <li v-for="w in project.wires" :key="w.id">
          <button
            type="button"
            :class="{ pinned: pinnedWireId === w.id }"
            :aria-pressed="pinnedWireId === w.id"
            @mouseenter="emit('hover-wire', w.id)"
            @mouseleave="emit('hover-wire', null)"
            @focus="emit('hover-wire', w.id)"
            @blur="emit('hover-wire', null)"
            @click="togglePin(w.id)"
          >
            <span class="swatch" :style="{ backgroundColor: w.color }" aria-hidden="true" />
            <span>{{ w.label }}</span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>
