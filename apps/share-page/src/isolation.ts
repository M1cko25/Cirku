/**
 * ESP32, ESP8266 and Raspberry Pi boards need SharedArrayBuffer, which browsers only allow on a
 * "cross-origin isolated" page. GitHub Pages can't send the headers for that, so `public/sw.js` adds
 * them, and the page reloads once to get them (ADR-113).
 */
export type Isolation = 'ready' | 'reloading' | 'unsupported'

const WAIT_MS = 8000
/** Kept in the history entry: it survives the reload and stores nothing on the visitor's device. */
const TRIED = 'cirkuIsolationTried'

function triedBefore(): boolean {
  return (history.state as Record<string, unknown> | null)?.[TRIED] === true
}

export async function ensureIsolated(): Promise<Isolation> {
  if (window.crossOriginIsolated) {
    if (triedBefore()) history.replaceState(null, '')
    return 'ready'
  }
  // Reloading did not help before: don't loop.
  if (triedBefore() || !('serviceWorker' in navigator)) return 'unsupported'
  try {
    await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
    const active = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), WAIT_MS)),
    ])
    if (!active) return 'unsupported'
  } catch (err) {
    console.warn('The service worker did not start', err)
    return 'unsupported'
  }
  history.replaceState({ [TRIED]: true }, '')
  location.reload()
  return 'reloading'
}
