<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { FilePlus2, FileText, Pencil, Trash2 } from '@lucide/vue'
import MonacoCodeEditor from '@/components/code/MonacoCodeEditor.vue'
import { piFilePrefix } from '@/services/piFiles'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'

/**
 * Python code tab of a Raspberry Pi (Network and Dashboard v1, section F): a small file list
 * of the Pi's files (`<pi id>/…` in the project) and a Python editor. No compile step.
 */
const props = defineProps<{
  /** Part instance id of the Pi. */
  piId: string
}>()

const projectStore = useProjectStore()
const simStore = useSimulationStore()

const MAIN = 'main.py'

const locked = computed(() => simStore.isEditingLocked)

/** Visible files, relative to /home/pi (hidden `.local/…`, `.keep` and dot-files left out). */
const files = computed(() => {
  const prefix = piFilePrefix(props.piId)
  return projectStore.project.files
    .filter((f) => f.path.startsWith(prefix))
    .map((f) => f.path.slice(prefix.length))
    .filter((rel) => !rel.split('/').some((seg) => seg.startsWith('.')))
    .sort((a, b) => (a === MAIN ? -1 : b === MAIN ? 1 : a.localeCompare(b)))
})

const selected = ref(MAIN)
watch(
  () => props.piId,
  () => {
    selected.value = MAIN
    cancelEdit()
  },
)
watch(files, (list) => {
  if (!list.includes(selected.value))
    selected.value = list.includes(MAIN) ? MAIN : (list[0] ?? MAIN)
})

const selectedPath = computed(() => `${piFilePrefix(props.piId)}${selected.value}`)
const source = computed(
  () => projectStore.project.files.find((f) => f.path === selectedPath.value)?.content ?? '',
)

function onSourceChange(next: string) {
  if (locked.value) return
  projectStore.setFileContent(selectedPath.value, next)
}

// ---- new / rename ----
const editing = ref<{ kind: 'new' } | { kind: 'rename'; from: string } | null>(null)
const draft = ref('')
const error = ref<string | null>(null)
const inputEl = ref<HTMLInputElement | null>(null)
function setInput(el: unknown) {
  inputEl.value = (el as HTMLInputElement | null) ?? null
}

function validName(name: string, except?: string): string | null {
  const n = name.trim()
  if (!n) return 'Enter a file name'
  if (n.startsWith('/') || n.split('/').some((s) => !s || s === '.' || s === '..')) {
    return 'Use a name like sensor.py or lib/util.py'
  }
  if (n.split('/').some((s) => s.startsWith('.'))) return 'Hidden files are not shown here'
  if (n !== except && files.value.includes(n)) return `${n} already exists`
  return null
}

function startNew() {
  if (locked.value) return
  editing.value = { kind: 'new' }
  draft.value = ''
  error.value = null
  void nextTick(() => inputEl.value?.focus())
}

function startRename(name: string) {
  if (locked.value || name === MAIN) return
  editing.value = { kind: 'rename', from: name }
  draft.value = name
  error.value = null
  void nextTick(() => inputEl.value?.select())
}

function cancelEdit() {
  editing.value = null
  error.value = null
}

function commitEdit() {
  const edit = editing.value
  if (!edit) return
  const name = draft.value.trim()
  if (edit.kind === 'rename' && name === edit.from) return cancelEdit()
  const problem = validName(name, edit.kind === 'rename' ? edit.from : undefined)
  if (problem) {
    error.value = problem
    return
  }
  const prefix = piFilePrefix(props.piId)
  try {
    if (edit.kind === 'new') {
      projectStore.run('write_file', { path: `${prefix}${name}`, content: '' })
    } else {
      projectStore.run('rename_file', { from: `${prefix}${edit.from}`, to: `${prefix}${name}` })
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
    return
  }
  selected.value = name
  cancelEdit()
}

function removeFile(name: string) {
  if (locked.value || name === MAIN) return
  projectStore.run('write_file', { path: `${piFilePrefix(props.piId)}${name}`, content: null })
}
</script>

<template>
  <div class="flex h-full min-h-0">
    <!-- File list -->
    <div
      class="flex w-44 shrink-0 flex-col border-r border-cirku-border bg-cirku-subtle/30 select-none"
      aria-label="Pi files"
    >
      <div class="flex h-7 shrink-0 items-center justify-between px-2.5">
        <span class="text-[10px] font-medium tracking-wide text-cirku-muted uppercase">Files</span>
        <button
          type="button"
          aria-label="New file"
          title="New file"
          :disabled="locked"
          class="inline-flex size-5 items-center justify-center rounded text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text disabled:cursor-not-allowed disabled:opacity-45"
          @click="startNew"
        >
          <FilePlus2 class="size-3.5" />
        </button>
      </div>
      <ul class="min-h-0 flex-1 overflow-y-auto pb-1" role="list">
        <li v-for="name in files" :key="name">
          <form
            v-if="editing?.kind === 'rename' && editing.from === name"
            class="px-1.5 py-0.5"
            @submit.prevent="commitEdit"
          >
            <input
              :ref="setInput"
              v-model="draft"
              aria-label="Rename file"
              class="h-6 w-full rounded border border-brand bg-cirku-panel px-1.5 font-mono text-[11px] text-cirku-text outline-none"
              @keydown.esc="cancelEdit"
              @blur="commitEdit"
            />
          </form>
          <div
            v-else
            :data-file="name"
            :class="[
              'group flex h-6 cursor-default items-center gap-1.5 px-2.5 font-mono text-[11px]',
              name === selected
                ? 'bg-brand/10 font-medium text-cirku-text'
                : 'text-cirku-muted hover:bg-cirku-subtle/70 hover:text-cirku-text',
            ]"
            @click="selected = name"
            @dblclick="startRename(name)"
          >
            <FileText class="size-3 shrink-0 opacity-70" />
            <span class="min-w-0 flex-1 truncate" :title="name">{{ name }}</span>
            <template v-if="name !== MAIN && !locked">
              <button
                type="button"
                :aria-label="`Rename ${name}`"
                class="hidden size-4 items-center justify-center rounded hover:text-cirku-text group-hover:inline-flex"
                @click.stop="startRename(name)"
              >
                <Pencil class="size-3" />
              </button>
              <button
                type="button"
                :aria-label="`Delete ${name}`"
                class="hidden size-4 items-center justify-center rounded hover:text-status-error group-hover:inline-flex"
                @click.stop="removeFile(name)"
              >
                <Trash2 class="size-3" />
              </button>
            </template>
          </div>
        </li>
        <li v-if="editing?.kind === 'new'">
          <form class="px-1.5 py-0.5" @submit.prevent="commitEdit">
            <input
              :ref="setInput"
              v-model="draft"
              placeholder="name.py"
              aria-label="New file name"
              class="h-6 w-full rounded border border-brand bg-cirku-panel px-1.5 font-mono text-[11px] text-cirku-text outline-none"
              @keydown.esc="cancelEdit"
            />
          </form>
        </li>
      </ul>
      <p v-if="error" role="alert" class="px-2.5 pb-1.5 text-[10px] text-status-error">
        {{ error }}
      </p>
    </div>

    <!-- Python editor -->
    <div class="min-h-0 min-w-0 flex-1">
      <MonacoCodeEditor
        :key="selectedPath"
        :model-value="source"
        language="python"
        :read-only="locked"
        @update:model-value="onSourceChange"
      />
    </div>
  </div>
</template>
