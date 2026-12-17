import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { AiModelInfo, Platform } from '@cirku/ui'

/** The recommended Claude model when the user has not picked one (Models API list, 2026-12). */
export const DEFAULT_AI_MODEL = 'claude-opus-5-5'
const MODEL_STORAGE_KEY = 'cirku.ai.model'

function readStoredModel(): string | null {
  try {
    return globalThis.localStorage?.getItem(MODEL_STORAGE_KEY) ?? null
  } catch {
    return null
  }
}

/** Keeps the saved choice if the provider still offers it, else the recommended model, else the first. */
export function pickModel(models: readonly AiModelInfo[], saved: string | null): string {
  if (saved && models.some((m) => m.id === saved)) return saved
  if (models.some((m) => m.id === DEFAULT_AI_MODEL)) return DEFAULT_AI_MODEL
  return models[0]?.id ?? saved ?? DEFAULT_AI_MODEL
}

export type KeyCheck =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'ok'; text: string }
  | { state: 'error'; text: string }

/**
 * Settings → AI (6.2, ADR-058). The key is written to the OS keychain by the native side and
 * never read back here: the store only knows whether one is saved.
 */
export const useAiSettingsStore = defineStore('aiSettings', () => {
  const hasKey = ref(false)
  const models = ref<AiModelInfo[]>([])
  const model = ref(readStoredModel() ?? DEFAULT_AI_MODEL)
  const check = ref<KeyCheck>({ state: 'idle' })
  const loaded = ref(false)

  const modelName = computed(
    () => models.value.find((m) => m.id === model.value)?.displayName ?? model.value,
  )

  function setModel(id: string) {
    model.value = id
    try {
      globalThis.localStorage?.setItem(MODEL_STORAGE_KEY, id)
    } catch {
      // Not persisted; fine.
    }
  }

  async function refresh(platform: Platform) {
    try {
      hasKey.value = (await platform.aiKeyStatus()).hasKey
    } catch {
      hasKey.value = false
    }
    loaded.value = true
  }

  /** Lists models with the saved key: this is also the key test. */
  async function testKey(platform: Platform) {
    check.value = { state: 'checking' }
    try {
      const list = (await platform.aiListModels()).filter((m) => m.id.startsWith('claude'))
      models.value = list
      setModel(pickModel(list, model.value))
      check.value = { state: 'ok', text: `Connected · ${modelName.value}` }
    } catch (e) {
      check.value = { state: 'error', text: e instanceof Error ? e.message : String(e) }
    }
  }

  async function saveKey(platform: Platform, key: string) {
    try {
      await platform.aiSaveKey(key)
    } catch (e) {
      check.value = { state: 'error', text: e instanceof Error ? e.message : String(e) }
      return
    }
    hasKey.value = true
    await testKey(platform)
  }

  async function removeKey(platform: Platform) {
    await platform.aiRemoveKey()
    hasKey.value = false
    models.value = []
    check.value = { state: 'idle' }
  }

  return {
    hasKey,
    models,
    model,
    modelName,
    check,
    loaded,
    setModel,
    refresh,
    testKey,
    saveKey,
    removeKey,
  }
})
