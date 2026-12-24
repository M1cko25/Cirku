import { onBeforeUnmount, onMounted } from 'vue'
import { usePlatform } from '@cirku/ui'
import { parseDeepLink, type DeepLink } from '@/services/cloud/authService'
import { useAuthStore } from '@/stores/auth'

export interface LinkHandlers {
  /** `cirku://open/<slug>` */
  open: (slug: string) => void | Promise<void>
  /** `cirku://market/<listing id>` */
  market: (id: string) => void | Promise<void>
}

/**
 * Receives `cirku://` links from the OS (step 4.2 / 4.5): sign-in callbacks go to the auth store,
 * the others go to `handlers`.
 */
export function useDeepLinks(handlers: LinkHandlers) {
  const platform = usePlatform()
  const auth = useAuthStore()
  let unlisten: (() => void) | null = null
  let disposed = false

  async function handle(link: DeepLink | null) {
    if (!link) return
    if (link.kind === 'auth-callback') {
      await auth.handleAuthCallback(platform, link.code, link.error)
    } else if (link.kind === 'market') {
      await handlers.market(link.id)
    } else {
      await handlers.open(link.slug)
    }
  }

  onMounted(async () => {
    await auth.init(platform)
    if (disposed) return
    try {
      const off = await platform.onDeepLink((url) => void handle(parseDeepLink(url)))
      if (disposed) off()
      else unlisten = off
      const pending = await platform.takePendingDeepLinks()
      for (const url of pending) await handle(parseDeepLink(url))
    } catch {
      // Non-fatal: deep links are unavailable in this environment.
    }
  })

  onBeforeUnmount(() => {
    disposed = true
    unlisten?.()
    unlisten = null
  })
}
