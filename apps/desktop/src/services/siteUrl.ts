/** The Cirku website (manual, parts, marketplace), without a slash at the end. */
export const SITE_URL = (
  (import.meta.env.VITE_SITE_URL as string | undefined) || 'https://cirku-web.vercel.app'
).replace(/\/$/, '')
