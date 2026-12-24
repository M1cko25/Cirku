/**
 * The marketplace (Phase 11) is switched on per build, so a release can go out before it opens.
 * It also needs the cloud settings; without them the account status is `unavailable`.
 */
export const MARKET_ON = import.meta.env.VITE_MARKETPLACE === '1'

const SITE_URL = (
  (import.meta.env.VITE_SITE_URL as string | undefined) || 'https://cirku-web.vercel.app'
).replace(/\/$/, '')

export const marketUrl = (path = '') => `${SITE_URL}/marketplace${path}`
