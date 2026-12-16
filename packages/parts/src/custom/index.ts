import {
  createAliasBehaviour,
  createTemplateBehaviour,
  BEHAVIOUR_TEMPLATE_PROPERTIES,
} from '../behaviours/templates'
import type { PartBehaviourRegistry } from '../sdk/behaviour'
import type { CustomPartPackage } from './package'

export {
  buildDraftManifest,
  checkCustomPartDraft,
  CUSTOM_PART_TRIANGLE_BUDGET,
  type CustomPartCheckContext,
  type CustomPartDraft,
  type CustomPartDraftPin,
  type ScriptCheckState,
} from './checklist'
export {
  buildSourceMd,
  CIRKUPART_EXTENSION,
  CIRKUPART_FORMAT_VERSION,
  CIRKUPART_MAX_BYTES,
  CUSTOM_PART_ID_PREFIX,
  customPartBadge,
  customPartBehaviourSchema,
  customPartMetaSchema,
  isCustomPartId,
  makeCustomPartId,
  readCirkuPart,
  writeCirkuPart,
  type CirkuPartReadResult,
  type CustomPartBehaviour,
  type CustomPartMeta,
  type CustomPartPackage,
} from './package'

/**
 * Register behaviours for custom parts on top of the library registry:
 * "based on" reuses the base part's module, templates build a small module.
 * Script behaviours are not run in the live simulation yet (see ADR-026).
 */
export function registerCustomPartBehaviours(
  registry: PartBehaviourRegistry,
  parts: Iterable<Pick<CustomPartPackage, 'manifest' | 'meta'>>,
): void {
  for (const part of parts) {
    const id = part.manifest.id
    if (registry.has(id)) continue
    const b = part.meta.behaviour
    if (b.kind === 'based_on') {
      const base = registry.get(b.partId)
      if (base) registry.register(createAliasBehaviour(base, b.partId, id))
    } else if (b.kind === 'template') {
      registry.register(createTemplateBehaviour(b.template, id))
    }
  }
}

/** Default properties of a custom part (template properties so the inspector can edit them). */
export function customPartDefaultProperties(
  pkg: Pick<CustomPartPackage, 'meta'>,
): Record<string, unknown> {
  return pkg.meta.behaviour.kind === 'template'
    ? { ...BEHAVIOUR_TEMPLATE_PROPERTIES[pkg.meta.behaviour.template] }
    : {}
}
