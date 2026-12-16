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

    // Wire Uno 5V -> btn:1, btn:3 -> Uno D2; Pot across GND..5V -> Uno A0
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
      from: { partInstanceId: 'uno-1', pinId: '5V' },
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
})
