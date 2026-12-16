import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { GRAPHICS_PROFILES, type GraphicsLevel } from '@cirku/scene'
import {
  AutoQualityController,
  GRAPHICS_LEVEL_LABELS,
  loadGraphicsSetting,
  saveGraphicsSetting,
  type GraphicsQualitySetting,
} from '@/services/graphicsQuality'

/** How long the "Switched to … graphics" status-bar note stays visible. */
export const AUTO_NOTE_VISIBLE_MS = 15_000

function browserStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/**
 * Graphics quality (step 3.10). Rendering only: the simulation never reads this store, so results
 * are identical on every level.
 */
export const useGraphicsStore = defineStore('graphics', () => {
  const setting = ref<GraphicsQualitySetting>(loadGraphicsSetting(browserStorage()))
  const auto = new AutoQualityController('high')
  const autoLevel = ref<GraphicsLevel>('high')
  /** After Undo, Auto keeps the restored level for the rest of the session. */
  const autoHeld = ref(false)
  const autoNote = ref<{ from: GraphicsLevel; to: GraphicsLevel } | null>(null)
  let noteTimer: ReturnType<typeof setTimeout> | null = null

  const level = computed<GraphicsLevel>(() =>
    setting.value === 'auto' ? autoLevel.value : setting.value,
  )
  const profile = computed(() => GRAPHICS_PROFILES[level.value])
  const label = computed(() =>
    setting.value === 'auto'
      ? `Auto (${GRAPHICS_LEVEL_LABELS[autoLevel.value]})`
      : GRAPHICS_LEVEL_LABELS[setting.value],
  )
  const noteText = computed(() =>
    autoNote.value
      ? `Switched to ${GRAPHICS_LEVEL_LABELS[autoNote.value.to]} graphics for speed`
      : null,
  )

  function clearNote() {
    autoNote.value = null
    if (noteTimer) clearTimeout(noteTimer)
    noteTimer = null
  }

  function setSetting(next: GraphicsQualitySetting) {
    setting.value = next
    saveGraphicsSetting(browserStorage(), next)
    clearNote()
    autoHeld.value = false
    auto.reset('high')
    autoLevel.value = 'high'
  }

  /** Called with every fps reading from the viewport (every ~500 ms while rendering). */
  function reportFps(fps: number, nowMs: number, pageVisible = true) {
    if (setting.value !== 'auto' || autoHeld.value || !pageVisible) return
    const next = auto.sample(fps, nowMs)
    if (!next) return
    const from = autoLevel.value
    autoLevel.value = next
    autoNote.value = { from, to: next }
    if (noteTimer) clearTimeout(noteTimer)
    noteTimer = setTimeout(() => {
      autoNote.value = null
    }, AUTO_NOTE_VISIBLE_MS)
  }

  /** "Undo" in the status-bar note: go back up one level and stop stepping down this session. */
  function undoAutoStep() {
    const note = autoNote.value
    if (!note) return
    autoLevel.value = note.from
    auto.reset(note.from)
    autoHeld.value = true
    clearNote()
  }

  return {
    setting,
    level,
    profile,
    label,
    autoNote,
    noteText,
    autoHeld,
    setSetting,
    reportFps,
    undoAutoStep,
    clearNote,
  }
})
