import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import {
  clampLayout,
  loadLayoutPreferences,
  saveLayoutPreferences,
} from '@/services/layoutStorage'
import type {
  BottomTab,
  CameraPresetId,
  CameraRequest,
  LayoutPreferences,
  LeftTab,
  ViewportTool,
} from '@/types/layout'

export const useEditorStore = defineStore('editor', () => {
  const initial = loadLayoutPreferences()

  const leftWidth = ref(initial.leftWidth)
  const leftCollapsed = ref(initial.leftCollapsed)
  const rightWidth = ref(initial.rightWidth)
  const rightCollapsed = ref(initial.rightCollapsed)
  const bottomHeight = ref(initial.bottomHeight)
  const bottomCollapsed = ref(initial.bottomCollapsed)
  const activeLeftTab = ref<LeftTab>(initial.activeLeftTab)
  const activeBottomTab = ref<BottomTab>(initial.activeBottomTab)

  const selectedPartId = ref<string | null>(null)
  const hiddenPartIds = ref<Set<string>>(new Set())
  const fullscreen = ref(false)
  const activeTool = ref<ViewportTool>('select')
  const cameraHintDismissed = ref(false)
  const fps = ref(60)
  const diagnosticsOpen = ref(false)

  const partsSearchFocusTick = ref(0)
  const cameraRequest = shallowRef<CameraRequest | null>(null)
  let cameraRequestSeq = 0

  function persistLayout() {
    const prefs: LayoutPreferences = clampLayout({
      leftWidth: leftWidth.value,
      leftCollapsed: leftCollapsed.value,
      rightWidth: rightWidth.value,
      rightCollapsed: rightCollapsed.value,
      bottomHeight: bottomHeight.value,
      bottomCollapsed: bottomCollapsed.value,
      activeLeftTab: activeLeftTab.value,
      activeBottomTab: activeBottomTab.value,
    })
    leftWidth.value = prefs.leftWidth
    rightWidth.value = prefs.rightWidth
    bottomHeight.value = prefs.bottomHeight
    saveLayoutPreferences(prefs)
  }

  function selectLeftTab(tab: LeftTab) {
    if (activeLeftTab.value === tab && !leftCollapsed.value) {
      leftCollapsed.value = true
    } else {
      activeLeftTab.value = tab
      leftCollapsed.value = false
    }
    persistLayout()
  }

  function setLeftCollapsed(collapsed: boolean) {
    leftCollapsed.value = collapsed
    persistLayout()
  }

  function setLeftWidth(width: number) {
    leftWidth.value = width
    persistLayout()
  }

  function toggleRightCollapsed() {
    rightCollapsed.value = !rightCollapsed.value
    persistLayout()
  }

  function setRightCollapsed(collapsed: boolean) {
    rightCollapsed.value = collapsed
    persistLayout()
  }

  function setRightWidth(width: number) {
    rightWidth.value = width
    persistLayout()
  }

  function selectBottomTab(tab: BottomTab) {
    if (activeBottomTab.value === tab && !bottomCollapsed.value) {
      bottomCollapsed.value = true
    } else {
      activeBottomTab.value = tab
      bottomCollapsed.value = false
    }
    persistLayout()
  }

  function toggleBottomCollapsed() {
    bottomCollapsed.value = !bottomCollapsed.value
    persistLayout()
  }

  function setBottomHeight(height: number) {
    bottomHeight.value = height
    persistLayout()
  }

  function selectPart(id: string | null) {
    selectedPartId.value = id
  }

  function togglePartVisibility(id: string) {
    const next = new Set(hiddenPartIds.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    hiddenPartIds.value = next
  }

  function isPartHidden(id: string): boolean {
    return hiddenPartIds.value.has(id)
  }

  function toggleFullscreen() {
    fullscreen.value = !fullscreen.value
  }

  function exitFullscreen() {
    fullscreen.value = false
  }

  function dismissCameraHint() {
    cameraHintDismissed.value = true
  }

  function setFps(nextFps: number) {
    if (Number.isFinite(nextFps) && nextFps >= 0) {
      fps.value = Math.round(nextFps)
    }
  }

  function requestPartsSearchFocus() {
    fullscreen.value = false
    activeLeftTab.value = 'parts'
    leftCollapsed.value = false
    persistLayout()
    partsSearchFocusTick.value++
  }

  function requestCameraPreset(preset: CameraPresetId) {
    cameraRequest.value = { kind: 'preset', preset, seq: ++cameraRequestSeq }
  }

  function requestCameraFocus(target: [number, number, number]) {
    cameraRequest.value = { kind: 'focus', target, seq: ++cameraRequestSeq }
  }

  function requestCameraHome() {
    cameraRequest.value = { kind: 'home', seq: ++cameraRequestSeq }
  }

  function setDiagnosticsOpen(open: boolean) {
    diagnosticsOpen.value = open
  }

  return {
    leftWidth,
    leftCollapsed,
    rightWidth,
    rightCollapsed,
    bottomHeight,
    bottomCollapsed,
    activeLeftTab,
    activeBottomTab,
    selectedPartId,
    hiddenPartIds,
    fullscreen,
    activeTool,
    cameraHintDismissed,
    fps,
    diagnosticsOpen,
    partsSearchFocusTick,
    cameraRequest,
    selectLeftTab,
    setLeftCollapsed,
    setLeftWidth,
    toggleRightCollapsed,
    setRightCollapsed,
    setRightWidth,
    selectBottomTab,
    toggleBottomCollapsed,
    setBottomHeight,
    selectPart,
    togglePartVisibility,
    isPartHidden,
    toggleFullscreen,
    exitFullscreen,
    dismissCameraHint,
    setFps,
    requestPartsSearchFocus,
    requestCameraPreset,
    requestCameraFocus,
    requestCameraHome,
    setDiagnosticsOpen,
  }
})
