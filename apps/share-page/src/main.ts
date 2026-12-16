import {
  deepLink,
  detectOs,
  DOWNLOAD_URL,
  fetchShareInfo,
  slugFromLocation,
  thumbnailUrl,
} from './share'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T
}

function showError(message: string) {
  el('loading').hidden = true
  el('project').hidden = true
  el('error').hidden = false
  el('error-message').textContent = message
}

const os = detectOs(navigator.userAgent)
for (const a of document.querySelectorAll<HTMLAnchorElement>('[data-os]')) {
  a.href = DOWNLOAD_URL
  if (a.dataset.os === os) a.classList.add('primary-outline')
}

async function main() {
  const slug = slugFromLocation(location.pathname, location.search)
  if (!slug) return showError('This share link is not valid.')
  if (!url || !key) return showError('This page is not set up yet (missing Supabase settings).')
  try {
    const info = await fetchShareInfo(url, key, slug)
    if (!info) return showError('This share link was switched off or does not exist.')
    document.title = `${info.title} · Cirku`
    el('title').textContent = info.title
    el('owner').textContent = info.owner_name
    el<HTMLAnchorElement>('open').href = deepLink(slug)
    const thumb = thumbnailUrl(url, info.thumbnail_path, info.updated_at)
    if (thumb) {
      const img = el<HTMLImageElement>('thumb')
      img.src = thumb
      img.hidden = false
      el('thumb-empty').hidden = true
    }
    el('loading').hidden = true
    el('project').hidden = false
  } catch (err) {
    showError(err instanceof Error ? err.message : 'The project could not be loaded.')
  }
}

void main()
