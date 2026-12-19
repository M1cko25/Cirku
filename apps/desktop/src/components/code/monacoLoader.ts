import type * as MonacoApi from 'monaco-editor/editor.js'

/**
 * Loads Monaco core with the C++ (Arduino), Python and JavaScript (behaviour scripts) grammars only (trimmed per owner decision)
 * and installs the editor worker. Split out so tests can replace it.
 */
export async function loadMonaco(): Promise<typeof MonacoApi> {
  const [{ default: EditorWorker }, monaco] = await Promise.all([
    import('monaco-editor/editor/editor.worker.js?worker'),
    import('monaco-editor/editor.js'),
    import('monaco-editor/languages/definitions/cpp/register.js'),
    import('monaco-editor/languages/definitions/python/register.js'),
    import('monaco-editor/languages/definitions/javascript/register.js'),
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
  const globalScope = self as unknown as {
    MonacoEnvironment?: { getWorker: () => Worker }
  }
  if (!globalScope.MonacoEnvironment) {
    globalScope.MonacoEnvironment = {
      getWorker: () => new EditorWorker(),
    }
  }
  return monaco
}
