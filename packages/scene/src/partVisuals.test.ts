import { describe, expect, it } from 'vitest'
import {
  BoxGeometry,
  Color,
  DataTexture,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Texture,
} from 'three'
import {
  applyLedLensTint,
  applyNeoPixelColors,
  applyOledScreen,
  applyRelayVisual,
  applyServoAngle,
  createPinHighlightMarker,
  disposeOwnedVisual,
  LED_LENS_APPEARANCE,
  LED_LENS_MATERIAL_NAME,
  OLED_SCREEN_MATERIAL_NAME,
  OLED_SCREEN_MESH_NAME,
  PIN_HIGHLIGHT_NORMAL_CORE,
  PIN_HIGHLIGHT_OCCUPIED_CORE,
  SERVO_HORN_NODE_NAME,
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

  it('rotates servo anim_horn, toggles relay indicator LEDs, updates OLED DataTexture, and tints NeoPixel LEDs', () => {
    // 1. Servo horn rotation
    const servoRoot = new Group()
    const horn = new Group()
    horn.name = SERVO_HORN_NODE_NAME
    servoRoot.add(horn)
    expect(applyServoAngle(servoRoot, 90)).toBe(true)
    expect(horn.rotation.y).toBeCloseTo(0, 5)
    expect(applyServoAngle(servoRoot, 180)).toBe(true)
    expect(horn.rotation.y).toBeCloseTo(-Math.PI / 2, 5)
    expect(applyServoAngle(servoRoot, 0)).toBe(true)
    expect(horn.rotation.y).toBeCloseTo(Math.PI / 2, 5)

    // 2. Relay indicator LEDs
    const relayRoot = new Group()
    const pwrMesh = new Mesh(
      new BoxGeometry(0.001, 0.001, 0.001),
      new MeshStandardMaterial({ name: 'M_Emit_power' }),
    )
    pwrMesh.name = 'light_power'
    const statusMesh = new Mesh(
      new BoxGeometry(0.001, 0.001, 0.001),
      new MeshStandardMaterial({ name: 'M_Emit_status' }),
    )
    statusMesh.name = 'light_status'
    relayRoot.add(pwrMesh, statusMesh)
    const relayClones: Material[] = []
    expect(applyRelayVisual(relayRoot, { powered: true, energized: true }, relayClones)).toBe(true)
    expect((pwrMesh.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1)
    expect((statusMesh.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1)
    for (const m of relayClones) m.dispose()

    // 3. SSD1306 OLED live DataTexture on `screen`
    const oledRoot = new Group()
    const screenMesh = new Mesh(
      new BoxGeometry(0.02, 0.01, 0.001),
      new MeshStandardMaterial({ name: OLED_SCREEN_MATERIAL_NAME }),
    )
    screenMesh.name = OLED_SCREEN_MESH_NAME
    oledRoot.add(screenMesh)
    const oledClones: Material[] = []
    const oledTextures: Texture[] = []
    const fb = new Uint8Array(1024)
    fb[0] = 0x01 // top-left pixel (x=0, y=0) lit
    expect(
      applyOledScreen(
        oledRoot,
        { width: 128, height: 64, framebuffer: fb, displayOn: true, inverted: false },
        oledClones,
        oledTextures,
      ),
    ).toBe(true)
    expect(oledTextures).toHaveLength(1)
    const tex = oledTextures[0] as DataTexture
    // Top-left (x=0, y=0) maps to flipped row 63, col 0
    const topLeftOff = 63 * 128 * 4
    expect((tex.image.data as Uint8Array)[topLeftOff]).toBeGreaterThan(180)
    // Neighbor (x=1, y=0) is dark
    expect((tex.image.data as Uint8Array)[topLeftOff + 4]).toBeLessThan(20)
    for (const m of oledClones) m.dispose()
    for (const t of oledTextures) t.dispose()

    // 4. NeoPixel per-pixel RGB colours
    const npRoot = new Group()
    const px0 = new Mesh(
      new BoxGeometry(0.005, 0.002, 0.005),
      new MeshStandardMaterial({ name: 'M_Emit_px0' }),
    )
    px0.name = 'light_px0'
    const px1 = new Mesh(
      new BoxGeometry(0.005, 0.002, 0.005),
      new MeshStandardMaterial({ name: 'M_Emit_px1' }),
    )
    px1.name = 'light_px1'
    npRoot.add(px0, px1)
    const npClones: Material[] = []
    const rgb = new Uint8Array([255, 0, 0, 0, 0, 255])
    expect(applyNeoPixelColors(npRoot, { pixelsRgb: rgb, pixelCount: 2 }, npClones)).toBe(true)
    expect((px0.material as MeshStandardMaterial).emissive.r).toBeCloseTo(1, 3)
    expect((px0.material as MeshStandardMaterial).emissive.b).toBeCloseTo(0, 3)
    expect((px1.material as MeshStandardMaterial).emissive.b).toBeCloseTo(1, 3)
    for (const m of npClones) m.dispose()
  })
})
