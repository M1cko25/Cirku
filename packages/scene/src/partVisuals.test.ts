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
  Vector3,
} from 'three'
import {
  applyDipSwitchState,
  applyIrRemoteState,
  applyKeypadState,
  applyLcdScreen,
  applyLedLensTint,
  applyMotorAngle,
  applySeg7Display,
  applySolenoidLatch,
  applySoundRings,
  applySwitchLeverState,
  applyTouchSensorState,
  findDipSwitchIndex,
  findIrRemoteKey,
  findKeypadKey,
  lcdFrameRgba,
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
  SOUND_RINGS_NAME,
} from './partVisuals'

describe('partVisuals', () => {
  it('draws the sound rings over the buzzer wherever it stands and however it is turned', () => {
    const partRoot = new Group()
    partRoot.position.set(-0.12, 0.03, 0.05)
    partRoot.rotation.y = 0.7
    const content = new Group()
    partRoot.add(content)
    const body = new Mesh(new BoxGeometry(0.012, 0.01, 0.012), new MeshStandardMaterial())
    body.position.set(0.002, 0.005, 0)
    content.add(body)
    partRoot.updateMatrixWorld(true) // the scene has been drawn before the buzzer sounds

    applySoundRings(content, { active: true, volume: 1, frequencyHz: 440 }, 0)

    const rings = content.getObjectByName(SOUND_RINGS_NAME)!
    const above = body.localToWorld(new Vector3(0, 0.007, 0)) // 2 mm over the top face
    expect(rings.getWorldPosition(new Vector3()).distanceTo(above)).toBeLessThan(1e-9)
  })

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

    // 2b. Relay bank: one LED per channel
    const bankRoot = new Group()
    const bankLeds = [1, 2].map((n) => {
      const led = new Mesh(
        new BoxGeometry(0.001, 0.001, 0.001),
        new MeshStandardMaterial({ name: `M_Emit_k${n}` }),
      )
      led.name = `light_k${n}`
      bankRoot.add(led)
      return led
    })
    const bankClones: Material[] = []
    applyRelayVisual(
      bankRoot,
      { powered: true, energized: false, channels: [false, true] },
      bankClones,
    )
    expect((bankLeds[0]!.material as MeshStandardMaterial).emissiveIntensity).toBe(0)
    expect((bankLeds[1]!.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1)
    for (const m of bankClones) m.dispose()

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
    // Top-left (x=0, y=0) is the first texture row (the screen's v = 0 edge is the header side)
    const topLeftOff = 0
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

describe('partVisuals — 7-segment, LCD, solenoid and motor', () => {
  it('lights only the masked segments and the colon', () => {
    const root = new Group()
    const mk = (name: string) => {
      const mesh = new Mesh(
        new BoxGeometry(0.001, 0.001, 0.001),
        new MeshStandardMaterial({ name: 'M_Emit_x' }),
      )
      mesh.name = name
      root.add(mesh)
      return mesh
    }
    const a = mk('light_d0a')
    const b = mk('light_d0b')
    const dp = mk('light_d0dp')
    const colon = mk('light_colon')
    const clones: Material[] = []
    const segments = new Uint8Array([0b10000001])
    expect(applySeg7Display(root, { segments, colon: true, brightness: 1, on: true }, clones)).toBe(
      true,
    )
    expect((a.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1)
    expect((b.material as MeshStandardMaterial).emissiveIntensity).toBe(0)
    expect((dp.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1)
    expect((colon.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1)
    applySeg7Display(root, { segments, colon: false, brightness: 1, on: false }, clones)
    expect((a.material as MeshStandardMaterial).emissiveIntensity).toBe(0)
    for (const m of clones) m.dispose()
  })

  it('draws LCD characters, the cursor and the backlight into the pixel image', () => {
    const chars = new Uint8Array(32).fill(0x20)
    chars[0] = 'A'.charCodeAt(0)
    const state = {
      cols: 16,
      rows: 2,
      chars,
      cgram: new Uint8Array(64),
      displayOn: true,
      cursorOn: true,
      blinkOn: false,
      cursor: { col: 1, row: 0 },
      backlight: true,
      backlightColor: 'blue',
    }
    const { width, height, rgba } = lcdFrameRgba(state)
    expect([width, height]).toEqual([97, 22])
    // pixel (x, y) from the top of the glass lives on texture row y
    const px = (x: number, y: number) => rgba[(y * width + x) * 4]!
    // 'A' top row is 0b01110: x = 2..4 of the cell lit (bright), x = 1 unlit (blue background)
    expect(px(1 + 2, 1)).toBeGreaterThan(200)
    expect(px(1 + 0, 1)).toBeLessThan(80)
    // cursor underline under column 1, row 7 of the cell
    expect(px(1 + 6, 1 + 7)).toBeGreaterThan(200)
    // backlight off darkens the whole glass
    const dark = lcdFrameRgba({ ...state, backlight: false })
    expect(dark.rgba[0]).toBeLessThan(60)
    // contrast screw: fully down hides the text, fully up fills every dot, the middle is normal
    const at = (contrast: number, x: number) =>
      lcdFrameRgba({ ...state, contrast }).rgba[(1 * width + x) * 4]!
    expect(at(0, 3)).toBe(at(0, 1))
    expect(at(1, 3)).toBe(at(1, 1))
    expect(at(1, 1)).toBeGreaterThan(200)
    expect(at(0.5, 3)).toBe(px(3, 1))
    // display off: no glyphs
    const off = lcdFrameRgba({ ...state, displayOn: false })
    expect(off.rgba[(1 * width + 3) * 4]).toBeLessThan(80)
  })

  it('writes the LCD image onto the screen mesh as a nearest-filtered DataTexture', () => {
    const root = new Group()
    const screen = new Mesh(
      new BoxGeometry(0.06, 0.001, 0.015),
      new MeshStandardMaterial({ name: 'M_Screen' }),
    )
    screen.name = 'screen'
    root.add(screen)
    const clones: Material[] = []
    const textures: Texture[] = []
    const state = {
      cols: 16,
      rows: 2,
      chars: new Uint8Array(32).fill(0x41),
      cgram: new Uint8Array(64),
      displayOn: true,
      cursorOn: false,
      blinkOn: false,
      cursor: null,
      backlight: true,
      backlightColor: 'green',
    }
    expect(applyLcdScreen(root, state, clones, textures)).toBe(true)
    expect(textures).toHaveLength(1)
    expect((textures[0] as DataTexture).image.width).toBe(97)
    // a second update reuses the texture
    expect(applyLcdScreen(root, { ...state, backlight: false }, clones, textures)).toBe(true)
    expect(textures).toHaveLength(1)
    for (const m of clones) m.dispose()
    for (const tx of textures) tx.dispose()
  })

  it('slides the solenoid latch back 8 mm and spins the rotor, shaft and wheel nodes', () => {
    const lock = new Group()
    const latch = new Group()
    latch.name = 'anim_latch'
    latch.position.x = 0.027
    lock.add(latch)
    expect(applySolenoidLatch(lock, 1)).toBe(true)
    expect(latch.position.x).toBeCloseTo(0.019, 6)
    applySolenoidLatch(lock, 0)
    expect(latch.position.x).toBeCloseTo(0.027, 6)

    const fan = new Group()
    const rotor = new Group()
    rotor.name = 'anim_rotor'
    fan.add(rotor)
    expect(applyMotorAngle(fan, 1.5)).toBe(true)
    expect(rotor.rotation.y).toBeCloseTo(1.5)

    const motor = new Group()
    const shaft = new Group()
    shaft.name = 'anim_shaft'
    motor.add(shaft)
    applyMotorAngle(motor, 0.5)
    expect(shaft.rotation.x).toBeCloseTo(0.5)

    const tt = new Group()
    const wheel = new Group()
    wheel.name = 'anim_wheel'
    tt.add(wheel)
    applyMotorAngle(tt, 0.25)
    expect(wheel.rotation.z).toBeCloseTo(0.25)
    expect(applyMotorAngle(new Group(), 1)).toBe(false)
  })

  it('animates toggle, slide, DIP, keypad, touch and IR remote controls and resolves hit nodes', () => {
    const toggle = new Group()
    const lever = new Group()
    lever.name = 'ctrl_lever'
    toggle.add(lever)
    applySwitchLeverState(toggle, 'switch_toggle', 0)
    expect(lever.rotation.z).toBeCloseTo((20 * Math.PI) / 180)
    applySwitchLeverState(toggle, 'switch_toggle', 1)
    expect(lever.rotation.z).toBeCloseTo((-20 * Math.PI) / 180)

    const slide = new Group()
    const slider = new Group()
    slider.name = 'ctrl_lever'
    slide.add(slider)
    applySwitchLeverState(slide, 'switch_slide', 0)
    expect(slider.position.x).toBeCloseTo(-0.0018)
    applySwitchLeverState(slide, 'switch_slide', 1)
    expect(slider.position.x).toBeCloseTo(0.0018)

    const dip = new Group()
    const sw2 = new Group()
    sw2.name = 'ctrl_sw2'
    sw2.position.z = 0.0016
    dip.add(sw2)
    applyDipSwitchState(dip, [false, true, false, false])
    expect(sw2.position.z).toBeCloseTo(-0.0016)
    expect(findDipSwitchIndex(sw2)).toBe(1)

    const keypad = new Group()
    const kHash = new Group()
    kHash.name = 'ctrl_key_hash'
    kHash.position.y = 0.0008
    keypad.add(kHash)
    applyKeypadState(keypad, ['#'])
    expect(kHash.position.y).toBeCloseTo(0.00035)
    expect(findKeypadKey(kHash)).toBe('#')

    // LCD keypad shield: named keys and the RESET button
    const shield = new Group()
    const kLeft = new Group()
    kLeft.name = 'ctrl_key_LEFT'
    kLeft.position.y = 0.001
    const kReset = new Group()
    kReset.name = 'ctrl_reset'
    kReset.position.y = 0.001
    shield.add(kLeft, kReset)
    applyKeypadState(shield, ['LEFT', 'RST'])
    expect(kLeft.position.y).toBeCloseTo(0.00055)
    expect(kReset.position.y).toBeCloseTo(0.00055)
    applyKeypadState(shield, [])
    expect(kLeft.position.y).toBeCloseTo(0.001)
    expect(findKeypadKey(kLeft)).toBe('LEFT')
    expect(findKeypadKey(kReset)).toBe('RST')

    const remote = new Group()
    const kChPlus = new Group()
    kChPlus.name = 'ctrl_key_ch_plus'
    kChPlus.position.y = 0.0062
    remote.add(kChPlus)
    applyIrRemoteState(remote, 'CH+')
    expect(kChPlus.position.y).toBeCloseTo(0.0057)
    expect(findIrRemoteKey(kChPlus)).toBe('CH+')

    const touch = new Group()
    const led = new Mesh(
      new BoxGeometry(0.002, 0.001, 0.002),
      new MeshStandardMaterial({ name: 'M_Emit_out' }),
    )
    led.name = 'light_out'
    touch.add(led)
    const clones: Material[] = []
    applyTouchSensorState(touch, true, clones)
    expect((led.material as MeshStandardMaterial).emissiveIntensity).toBeGreaterThan(1)
    applyTouchSensorState(touch, false, clones)
    expect((led.material as MeshStandardMaterial).emissiveIntensity).toBe(0)
    for (const m of clones) m.dispose()
  })
})
