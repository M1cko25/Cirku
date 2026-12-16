import { describe, expect, it } from 'vitest'
import {
  BoxGeometry,
  Color,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
} from 'three'
import {
  applyLedLensTint,
  createPinHighlightMarker,
  disposeOwnedVisual,
  LED_LENS_APPEARANCE,
  LED_LENS_MATERIAL_NAME,
  PIN_HIGHLIGHT_NORMAL_CORE,
  PIN_HIGHLIGHT_OCCUPIED_CORE,
  setPinHighlightOccupied,
} from './partVisuals'

describe('partVisuals', () => {
  it('tints M_LED_Lens via a cloned material without mutating the shared template material', () => {
    const sharedLensMat = new MeshStandardMaterial({
      name: LED_LENS_MATERIAL_NAME,
      color: '#d01f19',
      transparent: true,
      opacity: 0.8,
    })
    const metalMat = new MeshStandardMaterial({ name: 'M_Metal_Tin', color: '#999999' })

    const root = new Group()
    const lensMesh = new Mesh(new BoxGeometry(0.005, 0.008, 0.005), sharedLensMat)
    lensMesh.name = 'lens'
    const legsMesh = new Mesh(new BoxGeometry(0.001, 0.01, 0.001), metalMat)
    legsMesh.name = 'legs'
    root.add(lensMesh, legsMesh)

    const cloned: Material[] = []
    expect(applyLedLensTint(root, 'blue', cloned)).toBe(true)
    expect(cloned).toHaveLength(1)
    // Shared material stays red
    expect(sharedLensMat.color.getHex()).toBe(new Color('#d01f19').getHex())
    // Cloned instance material is tinted blue
    expect((lensMesh.material as MeshStandardMaterial).color.getHex()).toBe(
      new Color(LED_LENS_APPEARANCE.blue!.hex).getHex(),
    )
    // Non-lens material untouched
    expect(legsMesh.material).toBe(metalMat)

    // Subsequent tint updates the already-cloned material without extra clones
    expect(applyLedLensTint(root, 'green', cloned)).toBe(true)
    expect(cloned).toHaveLength(1)
    expect((lensMesh.material as MeshStandardMaterial).color.getHex()).toBe(
      new Color(LED_LENS_APPEARANCE.green!.hex).getHex(),
    )

    // Unknown color returns false
    expect(applyLedLensTint(root, 'ultraviolet', cloned)).toBe(false)

    // Clean up
    for (const m of cloned) m.dispose()
    sharedLensMat.dispose()
    metalMat.dispose()
    lensMesh.geometry.dispose()
    legsMesh.geometry.dispose()
  })

  it('creates a hidden, disposable pin highlight marker group that toggles orange/red for occupancy', () => {
    const marker = createPinHighlightMarker()
    expect(marker.visible).toBe(false)
    expect(marker.children.length).toBe(2)

    const core = marker.getObjectByName('cirku-pin-highlight-core') as Mesh
    const coreMat = core.material as MeshBasicMaterial
    expect(coreMat.color.getHex()).toBe(new Color(PIN_HIGHLIGHT_NORMAL_CORE).getHex())

    setPinHighlightOccupied(marker, true)
    expect(coreMat.color.getHex()).toBe(new Color(PIN_HIGHLIGHT_OCCUPIED_CORE).getHex())

    setPinHighlightOccupied(marker, false)
    expect(coreMat.color.getHex()).toBe(new Color(PIN_HIGHLIGHT_NORMAL_CORE).getHex())

    expect(() => disposeOwnedVisual(marker)).not.toThrow()
  })
})
