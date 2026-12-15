import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { LAYOUT_STORAGE_KEY } from '@/services/layoutStorage'
import { useEditorStore } from './editor'

describe('editor store', () => {
  beforeEach(() => {
    localStorage.removeItem(LAYOUT_STORAGE_KEY)
    setActivePinia(createPinia())
  })

  it('starts with Editor Shell v1 default layout and persists resize/collapse', () => {
    const editor = useEditorStore()
    expect(editor.leftWidth).toBe(280)
    expect(editor.rightWidth).toBe(300)
    expect(editor.bottomCollapsed).toBe(true)
    expect(editor.activeLeftTab).toBe('parts')

    editor.setLeftWidth(340)
    editor.selectBottomTab('problems')
    expect(editor.bottomCollapsed).toBe(false)
    expect(editor.activeBottomTab).toBe('problems')

    // Re-create store to verify persistence across reloads
    setActivePinia(createPinia())
    const reloaded = useEditorStore()
    expect(reloaded.leftWidth).toBe(340)
    expect(reloaded.bottomCollapsed).toBe(false)
    expect(reloaded.activeBottomTab).toBe('problems')
  })

  it('toggles left tab collapse when clicking the active tab', () => {
    const editor = useEditorStore()
    expect(editor.leftCollapsed).toBe(false)
    editor.selectLeftTab('parts')
    expect(editor.leftCollapsed).toBe(true)
    editor.selectLeftTab('scene')
    expect(editor.leftCollapsed).toBe(false)
    expect(editor.activeLeftTab).toBe('scene')
  })

  it('tracks part visibility, selection, fullscreen, and camera requests', () => {
    const editor = useEditorStore()
    editor.selectPart('uno-1')
    expect(editor.selectedPartId).toBe('uno-1')

    editor.togglePartVisibility('uno-1')
    expect(editor.isPartHidden('uno-1')).toBe(true)
    editor.togglePartVisibility('uno-1')
    expect(editor.isPartHidden('uno-1')).toBe(false)

    editor.toggleFullscreen()
    expect(editor.fullscreen).toBe(true)
    editor.exitFullscreen()
    expect(editor.fullscreen).toBe(false)

    editor.requestCameraPreset('top')
    expect(editor.cameraRequest).toMatchObject({ kind: 'preset', preset: 'top', seq: 1 })
    editor.requestCameraHome()
    expect(editor.cameraRequest).toMatchObject({ kind: 'home', seq: 2 })
  })
})
