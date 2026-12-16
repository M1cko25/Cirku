/**
 * Cloud limits (Accounts and Cloud v1, section E). The database enforces the same numbers in
 * `public.cirku_limits()` and the bucket size caps; checking here first gives a clear message
 * before any upload starts. Placeholders until Mico confirms them.
 */
export const CLOUD_LIMITS = {
  storageBytes: 500 * 1024 * 1024,
  modelBytes: 50 * 1024 * 1024,
  thumbnailBytes: 1024 * 1024,
  partBytes: 20 * 1024 * 1024,
  documentBytes: 10 * 1024 * 1024,
  shareLinksPerDay: 20,
  partUploadsPerDay: 30,
} as const

export type UploadKind = 'model' | 'part' | 'thumbnail'

const MB = 1024 * 1024

export class CloudLimitError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CloudLimitError'
  }
}

export function uploadLimitMessage(kind: UploadKind, label?: string): string {
  if (kind === 'model') {
    return `This model is too big to upload (max ${CLOUD_LIMITS.modelBytes / MB} MB)${label ? `: ${label}` : ''}.`
  }
  if (kind === 'part') {
    return `This custom part is too big to upload (max ${CLOUD_LIMITS.partBytes / MB} MB)${label ? `: ${label}` : ''}.`
  }
  return `This thumbnail is too big (max ${CLOUD_LIMITS.thumbnailBytes / MB} MB).`
}

export function assertUploadSize(kind: UploadKind, bytes: number, label?: string): void {
  const max =
    kind === 'model'
      ? CLOUD_LIMITS.modelBytes
      : kind === 'part'
        ? CLOUD_LIMITS.partBytes
        : CLOUD_LIMITS.thumbnailBytes
  if (bytes > max) throw new CloudLimitError(uploadLimitMessage(kind, label))
}
