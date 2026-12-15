import { onBeforeUnmount, onMounted, watch } from 'vue'
import { usePlatform } from '@cirku/ui'
import { AUTOSAVE_INTERVAL_MS } from '@/services/projectFileService'
import { useProjectFilesStore } from '@/stores/projectFiles'

export function useProjectFileSession() {
  const platform = usePlatform()
  const filesStore = useProjectFilesStore()

  let unlistenClose: (() => void) | null = null
  let unlistenOpenFile: (() => void) | null = null
  let autosaveTimer: number | null = null
  let disposed = false

  watch(
    () => filesStore.windowTitle,
    (title) => {
      void platform.setWindowTitle(title)
    },
    { immediate: true },
  )

  onMounted(async () => {
    void filesStore.refreshRecentFiles(platform)

    const recovery = await filesStore.checkStartupRecovery(platform)
    if (disposed) return

    try {
      const pending = await platform.takePendingOpenFiles()
      if (!disposed && pending.length > 0 && pending[0]) {
        await filesStore.openProjectPath(platform, pending[0], {
          skipUnsavedPrompt: true,
          preserveRecovery: recovery !== null,
        })
      }
    } catch {
      // Non-fatal if startup open-file channel is unavailable.
    }

    if (disposed) return

    try {
      const offOpen = await platform.onOpenFile((path) => {
        void filesStore.openProjectPath(platform, path)
      })
      if (disposed) offOpen()
      else unlistenOpenFile = offOpen
    } catch {
      // Non-fatal.
    }

    try {
      const offClose = await platform.onCloseRequested(() =>
        filesStore.handleCloseRequest(platform),
      )
      if (disposed) offClose()
      else unlistenClose = offClose
    } catch {
      // Non-fatal.
    }

    autosaveTimer = window.setInterval(() => {
      void filesStore.writeAutosaveIfDirty(platform)
    }, AUTOSAVE_INTERVAL_MS)
  })

  onBeforeUnmount(() => {
    disposed = true
    if (autosaveTimer !== null) {
      window.clearInterval(autosaveTimer)
      autosaveTimer = null
    }
    unlistenClose?.()
    unlistenClose = null
    unlistenOpenFile?.()
    unlistenOpenFile = null
  })
}
