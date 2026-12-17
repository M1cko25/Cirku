import type { Platform } from '@cirku/ui'
import type { AiProvider, ModelRequest, StreamEvent } from '@/types/assistant'

/** Streams through Rust, so the API key never reaches the webview (ADR-058). */
export function createTauriProvider(platform: Platform): AiProvider {
  return {
    async stream(request: ModelRequest, onEvent: (e: StreamEvent) => void, signal?: AbortSignal) {
      const requestId = crypto.randomUUID()
      await new Promise<void>((resolve, reject) => {
        let off: (() => void) | null = null
        const finish = (error?: Error) => {
          off?.()
          signal?.removeEventListener('abort', onAbort)
          if (error) reject(error)
          else resolve()
        }
        const onAbort = () => {
          void platform.aiCancel(requestId)
          finish()
        }
        void platform
          .onAiStream((message) => {
            if (message.requestId !== requestId) return
            if (message.kind === 'event') onEvent(message.data as StreamEvent)
            else if (message.kind === 'done') finish()
            else finish(new Error(message.data))
          })
          .then((unlisten) => {
            off = unlisten
            if (signal?.aborted) return onAbort()
            signal?.addEventListener('abort', onAbort)
            return platform
              .aiStreamMessage(requestId, request as unknown as Record<string, unknown>)
              .catch((e: unknown) => finish(new Error(e instanceof Error ? e.message : String(e))))
          })
      })
    },
  }
}
