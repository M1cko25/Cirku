<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type * as MonacoApi from 'monaco-editor/editor.js'
import type { CompileDiagnostic } from '@cirku/ui'

const props = withDefaults(
  defineProps<{
    modelValue: string
    diagnostics?: readonly CompileDiagnostic[]
    readOnly?: boolean
    revealLocation?: { line: number; column: number; seq: number } | null
  }>(),
  {
    diagnostics: () => [],
    readOnly: false,
    revealLocation: null,
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const containerRef = ref<HTMLElement | null>(null)
const fallbackMode = ref(false)

let monacoModule: typeof MonacoApi | null = null
let editorInstance: MonacoApi.editor.IStandaloneCodeEditor | null = null
let isSyncingFromProp = false
let disposed = false

let monacoThemeRegistered = false

function applyMarkers(diagnostics: readonly CompileDiagnostic[]) {
  if (!monacoModule || !editorInstance) return
  const model = editorInstance.getModel()
  if (!model) return

  const markers: MonacoApi.editor.IMarkerData[] = diagnostics.map((d) => {
    const maxLine = model.getLineCount()
    const line = Math.min(Math.max(1, d.line), maxLine)
    const lineLength = model.getLineLength(line)
    const startCol = Math.min(Math.max(1, d.column), Math.max(1, lineLength))
    const endCol = Math.max(startCol + 1, lineLength + 1)
    return {
      severity:
        d.severity === 'warning'
          ? monacoModule!.MarkerSeverity.Warning
          : monacoModule!.MarkerSeverity.Error,
      message: d.message,
      startLineNumber: line,
      startColumn: startCol,
      endLineNumber: line,
      endColumn: endCol,
    }
  })

  monacoModule.editor.setModelMarkers(model, 'cirku-arduino', markers)
}

function applyReveal(loc: { line: number; column: number } | null | undefined) {
  if (!loc || !editorInstance) return
  const model = editorInstance.getModel()
  if (!model) return
  const line = Math.min(Math.max(1, loc.line), model.getLineCount())
  const column = Math.max(1, loc.column)
  editorInstance.revealLineInCenter(line)
  editorInstance.setPosition({ lineNumber: line, column })
  editorInstance.focus()
}

onMounted(async () => {
  const el = containerRef.value
  if (!el) return

  // In jsdom tests (no canvas/Worker), fall back cleanly to a plain monospace editor.
  if (typeof window === 'undefined' || typeof Worker === 'undefined') {
    fallbackMode.value = true
    return
  }

  try {
    // Load only Monaco core + C++ (Arduino) & Python grammars (trimmed per owner decision).
    const [{ default: EditorWorker }, monaco] = await Promise.all([
      import('monaco-editor/editor/editor.worker.js?worker'),
      import('monaco-editor/editor.js'),
      import('monaco-editor/languages/definitions/cpp/register.js'),
      import('monaco-editor/languages/definitions/python/register.js'),
      import('monaco-editor/editor/browser/coreCommands.js'),
      import('monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js'),
      import('monaco-editor/editor/contrib/comment/browser/comment.js'),
      import('monaco-editor/editor/contrib/find/browser/findController.js'),
      import('monaco-editor/editor/contrib/folding/browser/folding.js'),
      import('monaco-editor/editor/contrib/hover/browser/hoverContribution.js'),
      import('monaco-editor/editor/contrib/indentation/browser/indentation.js'),
      import('monaco-editor/editor/contrib/linesOperations/browser/linesOperations.js'),
      import('monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js'),
    ])
    if (disposed || !containerRef.value) return

    const globalScope = self as unknown as {
      MonacoEnvironment?: { getWorker: () => Worker }
    }
    if (!globalScope.MonacoEnvironment) {
      globalScope.MonacoEnvironment = {
        getWorker: () => new EditorWorker(),
      }
    }

    if (!monacoThemeRegistered) {
      monaco.editor.defineTheme('cirku-light', {
        base: 'vs',
        inherit: true,
        rules: [
          { token: 'comment', foreground: '71717a', fontStyle: 'italic' },
          { token: 'keyword', foreground: 'b45309', fontStyle: 'bold' },
          { token: 'type', foreground: '2563eb' },
          { token: 'number', foreground: '16a34a' },
          { token: 'string', foreground: 'dc2626' },
        ],
        colors: {
          'editor.background': '#ffffff',
          'editor.foreground': '#18181b',
          'editor.lineHighlightBackground': '#f6f6f7',
          'editorLineNumber.foreground': '#a1a1aa',
          'editorLineNumber.activeForeground': '#18181b',
          'editorCursor.foreground': '#e0501f',
          'editor.selectionBackground': '#fdede6',
          'editorGutter.background': '#ffffff',
        },
      })
      monacoThemeRegistered = true
    }

    monacoModule = monaco
    const editor = monaco.editor.create(containerRef.value, {
      value: props.modelValue,
      language: 'cpp',
      theme: 'cirku-light',
      readOnly: props.readOnly,
      automaticLayout: true,
      lineNumbers: 'on',
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      fontSize: 12,
      lineHeight: 20,
      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
      tabSize: 2,
      insertSpaces: true,
      padding: { top: 8, bottom: 8 },
      overviewRulerBorder: false,
      renderLineHighlight: 'line',
      glyphMargin: false,
      folding: true,
    })

    editor.onDidChangeModelContent(() => {
      if (isSyncingFromProp) return
      emit('update:modelValue', editor.getValue())
    })

    editorInstance = editor
    applyMarkers(props.diagnostics)
    if (props.revealLocation) {
      applyReveal(props.revealLocation)
    }
  } catch {
    fallbackMode.value = true
  }
})

watch(
  () => props.modelValue,
  (next) => {
    if (!editorInstance) return
    if (editorInstance.getValue() === next) return
    isSyncingFromProp = true
    editorInstance.setValue(next)
    isSyncingFromProp = false
  },
)

watch(
  () => props.readOnly,
  (ro) => {
    editorInstance?.updateOptions({ readOnly: ro })
  },
)

watch(
  () => props.diagnostics,
  (diags) => {
    applyMarkers(diags)
  },
  { deep: true },
)

watch(
  () => props.revealLocation,
  (loc) => {
    applyReveal(loc)
  },
)

onBeforeUnmount(() => {
  disposed = true
  if (editorInstance) {
    const model = editorInstance.getModel()
    editorInstance.dispose()
    model?.dispose()
    editorInstance = null
  }
})
</script>

<template>
  <div class="relative h-full w-full overflow-hidden bg-cirku-panel">
    <textarea
      v-if="fallbackMode"
      :value="modelValue"
      :readonly="readOnly"
      spellcheck="false"
      aria-label="Arduino sketch code editor"
      class="h-full w-full resize-none border-0 bg-cirku-panel p-3 font-mono text-xs leading-5 text-cirku-text outline-none"
      @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
    />
    <div v-else ref="containerRef" class="h-full w-full" />
  </div>
</template>
