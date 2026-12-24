/**
 * "Look around in 3D" on a marketplace page (Phase 11): cirku-web shows this viewer in a frame with
 * `?embed=market` and hands it the project. The viewer has no account, so the website gets the file.
 */
import type { SharePayload } from './share'

export const READY = 'cirku-viewer:ready'
export const PROJECT = 'cirku-viewer:project'

const SITE_URL = (
  (import.meta.env.VITE_SITE_URL as string | undefined) || 'https://cirku-web.vercel.app'
).replace(/\/$/, '')
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/

export const isEmbed = (search: string): boolean =>
  new URLSearchParams(search).get('embed') === 'market'

/** Projects come only from the Cirku website, or from this computer while developing. */
export const isSite = (origin: string, dev: boolean = import.meta.env.DEV): boolean =>
  origin === new URL(SITE_URL).origin || (dev && LOCAL.test(origin))

/** The message as a share, or null when it is something else. */
export function readProject(data: unknown): SharePayload | null {
  const m = data as { type?: unknown; title?: unknown; document?: unknown } | null
  if (typeof m !== 'object' || m?.type !== PROJECT || !m.document) return null
  return {
    slug: '',
    title: typeof m.title === 'string' ? m.title : 'Cirku project',
    owner_name: '',
    thumbnail_path: null,
    updated_at: '',
    document: m.document,
    signed_paths: {},
  }
}

/** Tells the website that the viewer is listening, then waits for the project. */
export function receiveProject(): Promise<SharePayload> {
  return new Promise((resolve) => {
    window.addEventListener('message', function onMessage(e: MessageEvent) {
      if (e.source !== window.parent || !isSite(e.origin)) return
      const project = readProject(e.data)
      if (!project) return
      window.removeEventListener('message', onMessage)
      resolve(project)
    })
    // It says nothing about the visitor or the project, so any page that frames the viewer may see it.
    window.parent.postMessage({ type: READY }, '*')
  })
}
