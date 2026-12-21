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

  it('manages placing state, live transform preview, quick-place, and model problems', () => {
    const editor = useEditorStore()

    editor.startPlacing('dht22', 400, 300, false)
    expect(editor.placing).toMatchObject({
      partId: 'dht22',
      rotationY: 0,
      clientX: 400,
      clientY: 300,
      freeSnap: false,
    })
    expect(editor.placingLandingPose).toBeNull()

    editor.rotatePlacing90()
    expect(editor.placing?.rotationY).toBeCloseTo(Math.PI / 2, 5)
    editor.setPlacingFreeSnap(true)
    expect(editor.placing?.freeSnap).toBe(true)
    editor.setPlacingLandingPose({ position: [0.05, 0, 0.02], yawRad: Math.PI / 2 })
    expect(editor.placingLandingPose?.position).toEqual([0.05, 0, 0.02])
    editor.cancelPlacing()
    expect(editor.placing).toBeNull()
    expect(editor.placingLandingPose).toBeNull()

    editor.requestQuickPlace('uno')
    expect(editor.quickPlaceRequest).toMatchObject({ partId: 'uno', seq: 1 })

    editor.reportModelError('p-1', 'Model for Uno 1 could not load')
    editor.reportModelError('p-1', 'Model for Uno 1 could not load')
    expect(editor.problems).toHaveLength(1)
    editor.pruneProblemsForParts(new Set())
    expect(editor.problems).toHaveLength(0)
  })
})

describe('editor store selection set (Viewport Tools v1)', () => {
  beforeEach(() => {
    localStorage.removeItem(LAYOUT_STORAGE_KEY)
    setActivePinia(createPinia())
  })

  it('selectPart selects one part and selectedPartId follows the active part', () => {
    const editor = useEditorStore()
    editor.selectPart('a')
    expect(editor.selectedPartIds).toEqual(['a'])
    expect(editor.selectedPartId).toBe('a')
    editor.selectPart(null)
    expect(editor.selectedPartIds).toEqual([])
    expect(editor.selectedPartId).toBeNull()
  })

  it('adds, removes and toggles; the last added part becomes active', () => {
    const editor = useEditorStore()
    editor.selectPart('a')
    editor.addPartToSelection('b')
    editor.addPartToSelection('c')
    expect(editor.selectedPartIds).toEqual(['a', 'b', 'c'])
    expect(editor.activePartId).toBe('c')

    editor.removePartFromSelection('c')
    expect(editor.selectedPartIds).toEqual(['a', 'b'])
    expect(editor.activePartId).toBe('b')

    editor.togglePartSelection('a')
    expect(editor.selectedPartIds).toEqual(['b'])
    editor.togglePartSelection('a')
    expect(editor.selectedPartIds).toEqual(['b', 'a'])
    expect(editor.isPartSelected('a')).toBe(true)
    expect(editor.isPartSelected('zzz')).toBe(false)
  })

  it('select all keeps the active part when it is in the list; clear empties both', () => {
    const editor = useEditorStore()
    editor.selectPart('b')
    editor.selectAllParts(['a', 'b', 'c'])
    expect(editor.selectedPartIds).toEqual(['a', 'b', 'c'])
    expect(editor.activePartId).toBe('b')

    editor.clearPartSelection()
    expect(editor.selectedPartIds).toEqual([])
    expect(editor.activePartId).toBeNull()
  })

  it('updatePartSelection applies a box result with the Shift / Ctrl / plain modes', () => {
    const editor = useEditorStore()
    editor.setPartSelection(['a', 'b'])
    editor.updatePartSelection(['c', 'd'], 'add')
    expect(editor.selectedPartIds).toEqual(['a', 'b', 'c', 'd'])
    editor.updatePartSelection(['a', 'd'], 'remove')
    expect(editor.selectedPartIds).toEqual(['b', 'c'])
    expect(editor.activePartId).toBe('c')
    editor.updatePartSelection(['z'], 'replace')
    expect(editor.selectedPartIds).toEqual(['z'])
    editor.updatePartSelection([], 'replace')
    expect(editor.selectedPartIds).toEqual([])
  })

  it('selecting a wire, model or dashboard widget clears the part selection', () => {
    const editor = useEditorStore()
    editor.setPartSelection(['a', 'b'])
    editor.selectWire('w1')
    expect(editor.selectedPartIds).toEqual([])
    editor.setPartSelection(['a', 'b'])
    expect(editor.selectedWireId).toBeNull()
    editor.selectModel('m1')
    expect(editor.selectedPartIds).toEqual([])
  })
})

describe('editor store placing over a host (Phase 9 UI v1, section B)', () => {
  beforeEach(() => {
    localStorage.removeItem(LAYOUT_STORAGE_KEY)
    setActivePinia(createPinia())
  })

  it('keeps what the ghost is over until placing ends', () => {
    const editor = useEditorStore()
    editor.startPlacing('shield_proto', 10, 10)
    editor.setPlacingMount({ hostId: 'u1', state: 'fits', header: 'arduino_r3' })
    expect(editor.placingMount?.hostId).toBe('u1')
    editor.setPlacingMount({ hostId: 'p1', state: 'wrong', tip: 'This shield fits Uno and Mega' })
    expect(editor.placingMount?.state).toBe('wrong')
    editor.cancelPlacing()
    expect(editor.placingMount).toBeNull()
  })
})
