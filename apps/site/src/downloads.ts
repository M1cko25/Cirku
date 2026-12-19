export type SiteOs = 'windows' | 'macos' | 'linux'

export const RELEASES_URL = 'https://github.com/M1cko25/Cirku/releases/latest'

export interface DownloadOption {
  os: SiteOs
  label: string
  /** What the release attaches for this system (file names depend on the version). */
  files: string
}

export const DOWNLOADS: readonly DownloadOption[] = [
  { os: 'windows', label: 'Windows', files: 'Installer (.exe)' },
  { os: 'macos', label: 'macOS', files: 'Disk image (.dmg)' },
  { os: 'linux', label: 'Linux', files: 'AppImage, .deb or .rpm' },
]

/** The visitor's system from the user-agent text, or null (phones, unknown). */
export function detectOs(userAgent: string): SiteOs | null {
  const ua = userAgent.toLowerCase()
  if (ua.includes('android') || ua.includes('iphone') || ua.includes('ipad')) return null
  if (ua.includes('windows')) return 'windows'
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos'
  if (ua.includes('linux') || ua.includes('x11')) return 'linux'
  return null
}

/** Downloads with the visitor's system first. */
export function orderedDownloads(os: SiteOs | null): DownloadOption[] {
  return [...DOWNLOADS].sort((a, b) => Number(b.os === os) - Number(a.os === os))
}
