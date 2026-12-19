import { partCatalog, type PartManifest } from '@cirku/parts'
import type { CustomPartPackage } from '@cirku/parts/custom'
import { buildSpecGeometry, renderSpecPng } from '@cirku/parts/spec'
import { draftToPackage, type CustomPartDraftData } from './customParts'
import type { CustomPartUploadRequest, ProjectHost } from './host'

export type CustomPartsHostMethods = Pick<
  ProjectHost,
  | 'partLibrary'
  | 'getCustomPartDraft'
  | 'putCustomPartDraft'
  | 'saveCustomPartLocal'
  | 'testBehaviourScript'
  | 'requestCustomPartUpload'
>

/**
 * In-memory custom part storage for tests and headless runs (no disk, no cloud): drafts, "My parts"
 * and upload requests are plain maps and lists. The desktop app has its own host on the Pinia
 * stores (`apps/desktop/src/services/projectHost.ts`).
 */
export function createMemoryCustomPartsHost(
  options: {
    library?: ReadonlyMap<string, PartManifest>
    now?: () => string
    signedIn?: boolean
    /** Stands in for the sandbox test (only the desktop app has the worker); default: not available. */
    testScript?: ProjectHost['testBehaviourScript']
  } = {},
) {
  const base = options.library ?? partCatalog
  const now = options.now ?? (() => new Date().toISOString())
  const drafts = new Map<string, CustomPartDraftData>()
  const saved = new Map<string, CustomPartPackage>()
  const uploadRequests: { partId: string; visibility: string }[] = []
  const state = { signedIn: options.signedIn ?? false }

  const host: CustomPartsHostMethods = {
    partLibrary: () =>
      new Map([...base, ...[...saved.values()].map((p) => [p.manifest.id, p.manifest] as const)]),
    getCustomPartDraft: (id) => drafts.get(id) ?? null,
    testBehaviourScript:
      options.testScript ??
      (async () => ({ ok: false, message: 'scripts can only be tested in the app' })),
    putCustomPartDraft(draft) {
      drafts.set(draft.partId, draft)
    },
    async saveCustomPartLocal(draft) {
      const thumb = renderSpecPng(buildSpecGeometry(draft.spec), {
        width: 160,
        height: 160,
        pinDots: false,
      }).png
      const pkg = draftToPackage(draft, { modelGlb: null, thumbnailPng: thumb, now: now() })
      const replaced = saved.has(draft.partId)
      saved.set(draft.partId, pkg)
      return { partId: draft.partId, name: draft.name, replaced }
    },
    async requestCustomPartUpload(partId, visibility): Promise<CustomPartUploadRequest> {
      if (!state.signedIn) return { status: 'not_signed_in' }
      if (!saved.has(partId)) return { status: 'no_such_part' }
      uploadRequests.push({ partId, visibility })
      return {
        status: 'waiting_for_user',
        message: `Asked the user to upload "${partId}" as ${visibility}.`,
      }
    },
  }
  return { host, drafts, saved, uploadRequests, state }
}
