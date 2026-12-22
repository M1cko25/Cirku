import {
  createAliasBehaviour,
  createTemplateBehaviour,
  BEHAVIOUR_TEMPLATE_PROPERTIES,
} from '../behaviours/templates'
import type { PartBehaviourModule, PartBehaviourRegistry } from '../sdk/behaviour'
import { withControlVoltages } from './controls'
import { createScriptBehaviour, type ScriptRunner } from './script'
import type { CustomPartPackage } from './package'

export {
  createScriptBehaviour,
  sanitiseScriptOutput,
  SCRIPT_STEP_NS,
  STARTER_BEHAVIOUR_SCRIPT,
  type ScriptHandle,
  type ScriptInstanceInit,
  type ScriptRunner,
  type ScriptStepInput,
  type ScriptStepOutput,
} from './script'
export { resolveControlSpots } from './controls'
export {
  buildDraftManifest,
  checkCustomPartDraft,
  pinNeedsVoltage,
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
 * Script behaviours run through `scriptRunner` (the sim worker's locked-down script workers,
 * ADR-071); without a runner they stay inert.
 */
export function registerCustomPartBehaviours(
  registry: PartBehaviourRegistry,
  parts: Iterable<Pick<CustomPartPackage, 'manifest' | 'meta'> & { behaviourScript?: string | null }>,
  scriptRunner?: ScriptRunner,
): void {
  for (const part of parts) {
    const id = part.manifest.id
    if (registry.has(id)) continue
    const b = part.meta.behaviour
    let module: PartBehaviourModule | null = null
    if (b.kind === 'based_on') {
      const base = registry.get(b.partId)
      if (base) module = createAliasBehaviour(base, b.partId, id)
    } else if (b.kind === 'template') {
      module = createTemplateBehaviour(b.template, id)
    } else if (b.kind === 'script' && scriptRunner && part.behaviourScript) {
      module = createScriptBehaviour(id, scriptRunner)
    }
    module = withControlVoltages(module, id, part.manifest.controls)
    if (module) registry.register(module)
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
