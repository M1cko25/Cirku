import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { SERIAL_HELLO_ATMEGA328P_HEX } from '@cirku/emulators'
import { BREADBOARD_HOLE_TOP_Y, snapPartToBreadboards } from '@cirku/scene'
import { createMockPlatform } from '@cirku/ui'
import { useCompilerStore } from './compiler'
import { useEditorStore } from './editor'
import { useProjectStore } from './project'
import { useSimulationStore } from './simulation'

describe('useSimulationStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('locks editing while running or paused, unlocks on Stop, and steps sim clock deterministically', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const simStore = useSimulationStore()

    projectStore.run('add_part', {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno 1',
      transform: { position: [-0.09, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    })

    expect(simStore.isEditingLocked).toBe(false)
    expect(simStore.formattedSimTime).toBe('00:00.000')

    // Stepping from idle compiles and advances by one 1 ms slice in paused mode
    const stepped = await simStore.stepOnce(platform)
    expect(stepped).toBe(true)
    expect(simStore.status).toBe('paused')
    expect(simStore.isEditingLocked).toBe(true)
    expect(simStore.formattedSimTime).toBe('00:00.001')

    // Second step advances to 2 ms
    await simStore.stepOnce(platform)
    expect(simStore.formattedSimTime).toBe('00:00.002')

    // Stop resets clock and unlocks editing
    simStore.stop()
    expect(simStore.status).toBe('idle')
    expect(simStore.isEditingLocked).toBe(false)
    expect(simStore.formattedSimTime).toBe('00:00.000')
  })

  it('blocks Run and opens Problems tab when sketch compilation fails', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const compilerStore = useCompilerStore()
    const editorStore = useEditorStore()
    const simStore = useSimulationStore()

    projectStore.run('add_part', {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno 1',
    })
    compilerStore.updateBoardSource({ id: 'uno-1', partId: 'uno' }, '#error broken sketch\n')

    const started = await simStore.startOrResume(platform)
    expect(started).toBe(false)
    expect(simStore.status).toBe('idle')
    expect(simStore.isEditingLocked).toBe(false)
    expect(editorStore.activeBottomTab).toBe('problems')
    expect(editorStore.bottomCollapsed).toBe(false)
    expect(editorStore.problems.some((p) => p.source === 'compiler')).toBe(true)
  })

  it('lights an LED wired through a 220 ohm resistor on a breadboard and captures Serial TX output', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const compilerStore = useCompilerStore()
    const simStore = useSimulationStore()

    projectStore.run('add_part', {
      id: 'uno-1',
      partId: 'uno',
      name: 'Uno 1',
      transform: { position: [-0.09, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    })
    projectStore.run('add_part', {
      id: 'bb-1',
      partId: 'breadboard_400',
      name: 'Breadboard 1',
      transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: 1 },
    })
    const bbRef = {
      id: 'bb-1',
      partId: 'breadboard_400',
      position: [0, 0, 0] as [number, number, number],
      rotation: [0, 0, 0, 1] as [number, number, number, number],
    }

    const resSnap = snapPartToBreadboards({
      partId: 'resistor',
      worldPosition: [-0.00635, BREADBOARD_HOLE_TOP_Y, 0.00381],
      yawRad: 0,
      breadboards: [bbRef],
    })!
    projectStore.run('add_part', {
      id: 'r1',
      partId: 'resistor',
      name: 'Resistor 1',
      transform: { position: resSnap.snappedPosition, rotation: [0, 0, 0, 1], scale: 1 },
    })
    projectStore.run('set_part_property', { id: 'r1', key: 'resistance', value: 220 })

    const r1Col = Number(resSnap.contacts.find((c) => c.pinId === '1')!.holeId.slice(1))
    const r2Col = Number(resSnap.contacts.find((c) => c.pinId === '2')!.holeId.slice(1))

    const ledSnap = snapPartToBreadboards({
      partId: 'led_5mm',
      worldPosition: [
        resSnap.snappedPosition[0] + 0.00508 - 0.00127,
        BREADBOARD_HOLE_TOP_Y,
        0.00635,
      ],
      yawRad: 0,
      breadboards: [bbRef],
    })!
    projectStore.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { position: ledSnap.snappedPosition, rotation: [0, 0, 0, 1], scale: 1 },
    })

    const cathodeCol = Number(ledSnap.contacts.find((c) => c.pinId === 'cathode')!.holeId.slice(1))
    const anodeCol = Number(ledSnap.contacts.find((c) => c.pinId === 'anode')!.holeId.slice(1))
    expect(anodeCol).toBe(r2Col)

    // Wire Uno D13 -> resistor col 1, LED cathode col -> Uno GND_1
    projectStore.run('add_wire', {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'bb-1', pinId: `a${r1Col}` },
      color: '#eab308',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w2',
      from: { partInstanceId: 'bb-1', pinId: `a${cathodeCol}` },
      to: { partInstanceId: 'uno-1', pinId: 'GND_1' },
      color: '#18181b',
      bends: [],
    })

    // Step 5 ms with Blink HEX -> D13 goes HIGH immediately and LED glows!
    for (let i = 0; i < 5; i++) {
      await simStore.stepOnce(platform)
    }
    expect(simStore.ledBrightnessByPartId['led-1']).toBeGreaterThan(0.5)
    expect(simStore.boardLedsByPartId['uno-1']?.l13).toBe(1)

    simStore.stop()

    // Now load Serial-Hello HEX and confirm Serial monitor receives "hello"
    expect(
      compilerStore.loadCustomHexForBoard('uno-1', SERIAL_HELLO_ATMEGA328P_HEX, 'hello.hex'),
    ).toBe(true)
    for (let i = 0; i < 12; i++) {
      await simStore.stepOnce(platform)
    }
    const lines = simStore.serialLinesByBoardId['uno-1'] ?? []
    expect(lines.some((l) => l.text.includes('hello'))).toBe(true)
    simStore.stop()
  })

  it('updates live pin readings for push button press and potentiometer wiper voltage', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const simStore = useSimulationStore()

    projectStore.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
    projectStore.run('add_part', { id: 'btn-1', partId: 'button_6x6', name: 'Button 1' })
    projectStore.run('add_part', { id: 'pot-1', partId: 'pot_rotary_10k', name: 'Pot 1' })

    // Wire Uno 5V -> btn:1, btn:3 -> Uno D2; Pot across GND..ICSP_5V -> Uno A0
    projectStore.run('add_wire', {
      id: 'w-b1',
      from: { partInstanceId: 'uno-1', pinId: '5V' },
      to: { partInstanceId: 'btn-1', pinId: '1' },
      color: '#e5484d',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w-b2',
      from: { partInstanceId: 'btn-1', pinId: '3' },
      to: { partInstanceId: 'uno-1', pinId: 'D2' },
      color: '#eab308',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w-p1',
      from: { partInstanceId: 'uno-1', pinId: 'GND_1' },
      to: { partInstanceId: 'pot-1', pinId: '1' },
      color: '#18181b',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w-p2',
      // One wire per pin (step 3.5): the pot takes 5V from the ICSP header.
      from: { partInstanceId: 'uno-1', pinId: 'ICSP_5V' },
      to: { partInstanceId: 'pot-1', pinId: '3' },
      color: '#e5484d',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w-p3',
      from: { partInstanceId: 'pot-1', pinId: 'wiper' },
      to: { partInstanceId: 'uno-1', pinId: 'A0' },
      color: '#2563eb',
      bends: [],
    })

    await simStore.stepOnce(platform)
    expect(simStore.livePinReadingsByPartId['uno-1']?.['D2']?.label).toBe('FLOAT')
    expect(simStore.livePinReadingsByPartId['uno-1']?.['A0']?.label).toBe('ADC 512')

    // Press push button -> D2 reads HIGH; move pot to 100% -> A0 reads ADC 1023
    await simStore.setButtonPressed('btn-1', true)
    await simStore.setPotRatio('pot-1', 1)
    expect(simStore.livePinReadingsByPartId['uno-1']?.['D2']?.label).toBe('HIGH')
    expect(simStore.livePinReadingsByPartId['uno-1']?.['A0']?.label).toBe('ADC 1023')

    await simStore.setButtonPressed('btn-1', false)
    expect(simStore.livePinReadingsByPartId['uno-1']?.['D2']?.label).toBe('FLOAT')
    simStore.stop()
  })

  it('produces identical deterministic timestamped serial output across independent runs with the same seed', async () => {
    const runSerialCapture = async () => {
      setActivePinia(createPinia())
      const platform = createMockPlatform()
      const projectStore = useProjectStore()
      const compilerStore = useCompilerStore()
      const simStore = useSimulationStore()

      projectStore.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
      expect(
        compilerStore.loadCustomHexForBoard('uno-1', SERIAL_HELLO_ATMEGA328P_HEX, 'hello.hex'),
      ).toBe(true)

      for (let i = 0; i < 15; i++) {
        await simStore.stepOnce(platform)
      }
      const captured = (simStore.serialLinesByBoardId['uno-1'] ?? []).map((line) => ({
        timestamp: line.timestamp,
        timeNs: line.timeNs.toString(),
        text: line.text,
      }))
      simStore.stop()
      return captured
    }

    const run1 = await runSerialCapture()
    const run2 = await runSerialCapture()
    expect(run1.length).toBeGreaterThan(0)
    expect(run1).toEqual(run2)
  })

  it('toggles an LED live when pressing a push button running real arduino-cli compiled firmware', async () => {
    // Compiled offline by bundled arduino-cli + arduino:avr@1.8.6 from:
    //   void setup() { pinMode(2, INPUT_PULLUP); pinMode(13, OUTPUT); }
    //   void loop() { digitalWrite(13, digitalRead(2) == LOW ? HIGH : LOW); }
    const BUTTON_LED_UNO_HEX = [
      ':100000000C9461000C9473000C9473000C947300B6',
      ':100010000C9473000C9473000C9473000C94730094',
      ':100020000C9473000C9473000C9473000C94730084',
      ':100030000C9473000C9473000C9473000C94730074',
      ':100040000C949E000C9473000C9473000C94730039',
      ':100050000C9473000C9473000C9473000C94730054',
      ':100060000C9473000C94730000000000240027001F',
      ':100070002A000000000023002600290000000000E4',
      ':10008000250028002B0004040404040404040202D4',
      ':100090000202020203030303030301020408102007',
      ':1000A0004080010204081020010204081020000012',
      ':1000B0000008000201000003040700000000000027',
      ':1000C000000011241FBECFEFD8E0DEBFCDBF21E07E',
      ':1000D000A0E0B1E001C01D92A930B207E1F70E9493',
      ':1000E000E8000C94BC010C940000833081F028F4EB',
      ':1000F000813099F08230A9F008958730A9F08830D6',
      ':10010000C9F08430B1F4809180008F7D03C080916C',
      ':1001100080008F7780938000089584B58F7784BDA9',
      ':10012000089584B58F7DFBCF8091B0008F77809349',
      ':10013000B00008958091B0008F7DF9CF1F920F928B',
      ':100140000FB60F9211242F933F938F939F93AF93EA',
      ':10015000BF938091050190910601A0910701B09194',
      ':1001600008013091040123E0230F2D3758F5019643',
      ':10017000A11DB11D209304018093050190930601F8',
      ':10018000A0930701B09308018091000190910101B3',
      ':10019000A0910201B09103010196A11DB11D8093B0',
      ':1001A000000190930101A0930201B0930301BF915C',
      ':1001B000AF919F918F913F912F910F900FBE0F9014',
      ':1001C0001F90189526E8230F0296A11DB11DD2CFCE',
      ':1001D000789484B5826084BD84B5816084BD85B522',
      ':1001E000826085BD85B5816085BD80916E0081602E',
      ':1001F00080936E00109281008091810082608093D4',
      ':1002000081008091810081608093810080918000D5',
      ':100210008160809380008091B10084608093B10000',
      ':100220008091B00081608093B00080917A008460FA',
      ':1002300080937A0080917A00826080937A00809126',
      ':100240007A00816080937A0080917A008068809340',
      ':100250007A001092C1007CE9E72E70E0F72EF701DA',
      ':100260002491E8E8CE2EE0E0DE2EF601849188238A',
      ':10027000C1F090E0880F991FFC01E859FF4FA5914C',
      ':10028000B491FC01E458FF4FC591D4919FB7F89405',
      ':100290003C91822F809583238C938881282B2883FF',
      ':1002A0009FBFC7EAD0E0FE01249103E910E0F80106',
      ':1002B0008491882399F090E0880F991FFC01E859F8',
      ':1002C000FF4FA591B491FC01E458FF4F85919491A3',
      ':1002D0008FB7F8949C91292B2C938FBF20EB622E23',
      ':1002E00020E0722E3BEBA32E30E0B32E40E0842EB4',
      ':1002F00040E0942EF3018491F7015490F60144906C',
      ':10030000442009F434C081110E947500E42DF0E00E',
      ':10031000EE0FFF1FEE58FF4FA591B4918C9158221C',
      ':10032000442443945110412CF5018491FE015490D2',
      ':10033000F80134903320A1F081110E947500E32D63',
      ':10034000F0E0EE0FFF1FE458FF4FA591B4918FB777',
      ':10035000F8949C9141100EC0509459225C928FBF2A',
      ':100360008114910409F4C6CF0E940000C3CF442435',
      ':0C0370004394DACF592AF2CFF894FFCF63',
      ':00000001FF',
    ].join('\n')

    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const compilerStore = useCompilerStore()
    const simStore = useSimulationStore()

    projectStore.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
    projectStore.run('add_part', { id: 'btn-1', partId: 'button_6x6', name: 'Button 1' })
    projectStore.run('add_part', { id: 'r-1', partId: 'resistor', name: 'Resistor 1' })
    projectStore.run('set_part_property', { id: 'r-1', key: 'resistance', value: 220 })
    projectStore.run('add_part', { id: 'led-1', partId: 'led_5mm', name: 'LED 1' })

    // Button connects D2 to GND when pressed; D13 drives LED through 220 ohm resistor
    projectStore.run('add_wire', {
      id: 'w1',
      from: { partInstanceId: 'uno-1', pinId: 'D2' },
      to: { partInstanceId: 'btn-1', pinId: '1' },
      color: '#eab308',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w2',
      from: { partInstanceId: 'btn-1', pinId: '3' },
      to: { partInstanceId: 'uno-1', pinId: 'GND_1' },
      color: '#18181b',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w3',
      from: { partInstanceId: 'uno-1', pinId: 'D13' },
      to: { partInstanceId: 'r-1', pinId: '1' },
      color: '#ef4444',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w4',
      from: { partInstanceId: 'r-1', pinId: '2' },
      to: { partInstanceId: 'led-1', pinId: 'anode' },
      color: '#f97316',
      bends: [],
    })
    projectStore.run('add_wire', {
      id: 'w5',
      from: { partInstanceId: 'led-1', pinId: 'cathode' },
      to: { partInstanceId: 'uno-1', pinId: 'GND_2' },
      color: '#18181b',
      bends: [],
    })

    expect(compilerStore.loadCustomHexForBoard('uno-1', BUTTON_LED_UNO_HEX, 'btn_led.hex')).toBe(
      true,
    )

    // Button released: INPUT_PULLUP holds D2 HIGH -> firmware keeps D13 LOW -> LED off
    for (let i = 0; i < 4; i++) {
      await simStore.stepOnce(platform)
    }
    expect(simStore.ledBrightnessByPartId['led-1'] ?? 0).toBe(0)

    // Press button: D2 pulls LOW -> firmware drives D13 HIGH -> LED lights up!
    await simStore.setButtonPressed('btn-1', true)
    for (let i = 0; i < 4; i++) {
      await simStore.stepOnce(platform)
    }
    expect(simStore.ledBrightnessByPartId['led-1']).toBeGreaterThan(0.5)
    expect(simStore.boardLedsByPartId['uno-1']?.l13).toBe(1)

    // Release button: D2 returns HIGH -> firmware drives D13 LOW -> LED turns off!
    await simStore.setButtonPressed('btn-1', false)
    for (let i = 0; i < 4; i++) {
      await simStore.stepOnce(platform)
    }
    expect(simStore.ledBrightnessByPartId['led-1'] ?? 0).toBe(0)
    expect(simStore.boardLedsByPartId['uno-1']?.l13).toBe(0)

    simStore.stop()
  })

  it('bench supply: CV with LED + 220 ohm, live CC limit while running, kept and undoable after Stop', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const simStore = useSimulationStore()

    projectStore.run('add_part', { id: 'psu', partId: 'bench_psu', name: 'PSU 1' })
    projectStore.run('add_part', { id: 'r1', partId: 'resistor', name: 'R1' })
    projectStore.run('set_part_property', { id: 'r1', key: 'resistance', value: 220 })
    projectStore.run('add_part', { id: 'led', partId: 'led_5mm', name: 'LED 1' })
    const wires: [string, string, string, string][] = [
      ['psu', 'positive', 'r1', '1'],
      ['r1', '2', 'led', 'anode'],
      ['led', 'cathode', 'psu', 'negative'],
    ]
    wires.forEach(([a, ap, b, bp], i) =>
      projectStore.run('add_wire', {
        id: `w${i}`,
        from: { partInstanceId: a, pinId: ap },
        to: { partInstanceId: b, pinId: bp },
      }),
    )

    expect(await simStore.stepOnce(platform)).toBe(true)
    const cv = simStore.benchSupplyById.psu!
    expect(cv.mode).toBe('cv')
    expect(cv.current * 1000).toBeCloseTo(13.64, 1)
    const brightCv = simStore.ledBrightnessByPartId.led!
    expect(brightCv).toBeGreaterThan(0.6)

    await simStore.setBenchSupplySetting('psu', { iLimit: 0.005 })
    expect(simStore.benchSupplyById.psu!.mode).toBe('cc')
    expect(simStore.ledBrightnessByPartId.led!).toBeLessThan(brightCv)
    // Not written to the project while running
    expect(projectStore.project.parts.find((p) => p.id === 'psu')!.properties.i_limit).toBe(
      undefined,
    )

    simStore.stop()
    expect(projectStore.project.parts.find((p) => p.id === 'psu')!.properties.i_limit).toBe(0.005)
    projectStore.undo()
    expect(projectStore.project.parts.find((p) => p.id === 'psu')!.properties.i_limit).toBe(
      undefined,
    )

    // Stopped: an edit is an undoable project change
    await simStore.setBenchSupplySetting('psu', { vSet: 12 })
    expect(projectStore.project.parts.find((p) => p.id === 'psu')!.properties.v_set).toBe(12)
  })
  it('bench supply -> buck -> LED lights only while the buck input is powered (step 4.0b)', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const simStore = useSimulationStore()

    projectStore.run('add_part', { id: 'psu', partId: 'bench_psu', name: 'PSU 1' })
    projectStore.run('set_part_property', { id: 'psu', key: 'v_set', value: 12 })
    projectStore.run('add_part', { id: 'buck', partId: 'buck_lm2596', name: 'Buck 1' })
    projectStore.run('add_part', { id: 'r1', partId: 'resistor', name: 'R1' })
    projectStore.run('set_part_property', { id: 'r1', key: 'resistance', value: 220 })
    projectStore.run('add_part', { id: 'led', partId: 'led_5mm', name: 'LED 1' })
    const wires: [string, string, string, string][] = [
      ['psu', 'positive', 'buck', 'IN_P'],
      ['psu', 'negative', 'buck', 'IN_N'],
      ['buck', 'OUT_P', 'r1', '1'],
      ['r1', '2', 'led', 'anode'],
      ['led', 'cathode', 'buck', 'OUT_N'],
    ]
    wires.forEach(([a, ap, b, bp], i) =>
      projectStore.run('add_wire', {
        id: `w${i}`,
        from: { partInstanceId: a, pinId: ap },
        to: { partInstanceId: b, pinId: bp },
      }),
    )

    expect(await simStore.stepOnce(platform)).toBe(true)
    expect(simStore.ledBrightnessByPartId.led!).toBeGreaterThan(0.5)
    expect(simStore.livePinReadingsByPartId.buck?.OUT_P?.label).toBe('5 V')

    await simStore.setBenchSupplySetting('psu', { outputOn: false })
    expect(simStore.ledBrightnessByPartId.led ?? 0).toBe(0)
    expect(simStore.livePinReadingsByPartId.buck?.OUT_P?.label).toBe('FLOAT')
    simStore.stop()
  })

  it('keeps an onboard potentiometer where it was turned while running, as an undoable edit', async () => {
    const platform = createMockPlatform()
    const projectStore = useProjectStore()
    const simStore = useSimulationStore()
    projectStore.run('add_part', { id: 'uno-1', partId: 'uno', name: 'Uno 1' })
    projectStore.run('add_part', { id: 'pir', partId: 'pir_hcsr501', name: 'PIR' })
    const pir = () => projectStore.project.parts.find((p) => p.id === 'pir')!

    expect(await simStore.setTrimmer('pir', 'delay', 9)).toBe(true)
    expect(pir().properties.delay_s).toBe(9)
    expect(await simStore.setTrimmer('pir', 'vout', 9)).toBe(false)
    expect(await simStore.setTrimmer('uno-1', 'delay', 9)).toBe(false)

    await simStore.stepOnce(platform)
    expect(await simStore.setTrimmer('pir', 'delay', 1000)).toBe(true)
    expect(pir().properties.delay_s).toBe(9)
    expect(simStore.trimmerLive.pir).toEqual({ delay_s: 300 })
    simStore.stop()
    expect(pir().properties.delay_s).toBe(300)
    projectStore.undo()
    expect(pir().properties.delay_s).toBe(9)
  })
})
