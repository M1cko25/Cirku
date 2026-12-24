import { beforeEach, describe, expect, it } from 'vitest'
import { nextTick } from 'vue'
import { config, mount } from '@vue/test-utils'
import { createMockPlatform, PlatformKey } from '@cirku/ui'
import { createPinia, setActivePinia } from 'pinia'
import { quaternionToYawDeg } from '@cirku/scene'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import PartInspector from './PartInspector.vue'

config.global.provide = { [PlatformKey as symbol]: createMockPlatform() }

describe('PartInspector', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('displays position in cm and commits move_part in metres with undo support', async () => {
    const store = useProjectStore()
    store.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { position: [0.092, 0.0125, 0.005], rotation: [0, 0, 0, 1], scale: 1 },
    })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[0]! },
    })

    const xInput = wrapper.get<HTMLInputElement>('input[aria-label="Position X (cm)"]')
    expect(xInput.element.value).toBe('9.20')

    await xInput.setValue('12.5')
    await xInput.trigger('blur')

    expect(store.project.parts[0]?.transform.position[0]).toBeCloseTo(0.125, 6)

    store.undo()
    expect(store.project.parts[0]?.transform.position[0]).toBeCloseTo(0.092, 6)
  })

  it('updates displayed coordinates live during drag and clamps Y >= 0', async () => {
    const projectStore = useProjectStore()
    const editorStore = useEditorStore()
    projectStore.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { position: [0.01, 0.02, 0.03], rotation: [0, 0, 0, 1], scale: 1 },
    })

    const wrapper = mount(PartInspector, {
      props: { part: projectStore.project.parts[0]! },
    })

    editorStore.setLiveTransform('led-1', {
      position: [0.055, 0.0085, -0.02],
      rotation: [0, 0, 0, 1],
      scale: 1,
    })
    await nextTick()

    expect(wrapper.get<HTMLInputElement>('input[aria-label="Position X (cm)"]').element.value).toBe(
      '5.50',
    )
    expect(wrapper.get<HTMLInputElement>('input[aria-label="Position Y (cm)"]').element.value).toBe(
      '0.85',
    )

    editorStore.clearLiveTransform()
    await nextTick()

    const yInput = wrapper.get<HTMLInputElement>('input[aria-label="Position Y (cm)"]')
    await yInput.setValue('-4.5')
    await yInput.trigger('blur')
    expect(projectStore.project.parts[0]?.transform.position[1]).toBe(0)
  })

  it('edits vertical-axis rotation in degrees, flags invalid input red, and undoes cleanly', async () => {
    const store = useProjectStore()
    store.run('add_part', { id: 'led-1', partId: 'led_5mm', name: 'LED 1' })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[0]! },
    })

    const rotInput = wrapper.get<HTMLInputElement>('input[aria-label="Rotation (degrees)"]')
    expect(rotInput.element.value).toBe('0°')

    await rotInput.setValue('not-an-angle')
    await rotInput.trigger('blur')
    expect(rotInput.attributes('aria-invalid')).toBe('true')
    expect(quaternionToYawDeg(store.project.parts[0]!.transform.rotation)).toBe(0)

    await rotInput.setValue('90')
    await rotInput.trigger('blur')
    expect(rotInput.attributes('aria-invalid')).toBe('false')
    expect(quaternionToYawDeg(store.project.parts[0]!.transform.rotation)).toBe(90)

    store.undo()
    expect(quaternionToYawDeg(store.project.parts[0]!.transform.rotation)).toBe(0)
  })

  it('renames part via rename_part, reverts empty names, warns on duplicates, and undoes', async () => {
    const store = useProjectStore()
    store.run('add_part', { id: 'led-1', partId: 'led_5mm', name: 'LED 1' })
    store.run('add_part', { id: 'led-2', partId: 'led_5mm', name: 'LED 2' })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[1]! },
    })

    const nameInput = wrapper.get<HTMLInputElement>('input[aria-label="Part name"]')
    // Empty name reverts to old value
    await nameInput.setValue('   ')
    await nameInput.trigger('blur')
    expect(store.project.parts[1]?.name).toBe('LED 2')
    expect(nameInput.element.value).toBe('LED 2')

    // Duplicate name is allowed but shows amber warning
    await nameInput.setValue('LED 1')
    await nameInput.trigger('blur')
    expect(store.project.parts[1]?.name).toBe('LED 1')
    await wrapper.setProps({ part: store.project.parts[1]! })
    expect(wrapper.text()).toContain('Another part is called LED 1')

    store.undo()
    expect(store.project.parts[1]?.name).toBe('LED 2')
  })

  it('edits LED color swatches, shows modified dot, resets to default, and undoes', async () => {
    const store = useProjectStore()
    store.run('add_part', { id: 'led-1', partId: 'led_5mm', name: 'LED 1' })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[0]! },
    })

    // 6 swatches rendered
    const swatches = wrapper.findAll('[role="radio"]')
    expect(swatches).toHaveLength(6)
    expect(wrapper.find('[data-testid="modified-dot"]').exists()).toBe(false)

    // Pick Blue
    await wrapper.get('button[aria-label="Blue"]').trigger('click')
    expect(store.project.parts[0]?.properties.color).toBe('blue')
    await wrapper.setProps({ part: store.project.parts[0]! })
    expect(wrapper.find('[data-testid="modified-dot"]').exists()).toBe(true)

    // Reset to default
    await wrapper.get('button[aria-label="Reset Color to default"]').trigger('click')
    expect(store.project.parts[0]?.properties.color).toBeUndefined()
    await wrapper.setProps({ part: store.project.parts[0]! })
    expect(wrapper.find('[data-testid="modified-dot"]').exists()).toBe(false)

    // Undo reset -> back to blue; undo color change -> back to default
    store.undo()
    expect(store.project.parts[0]?.properties.color).toBe('blue')
    store.undo()
    expect(store.project.parts[0]?.properties.color).toBeUndefined()
  })

  it('parses unit prefixes on number properties, rejects invalid input without saving, and undoes', async () => {
    const store = useProjectStore()
    store.run('add_part', { id: 'r-1', partId: 'resistor', name: 'Resistor 1' })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[0]! },
    })

    const resInput = wrapper.get<HTMLInputElement>('input[aria-label="Resistance"]')
    expect(resInput.element.value).toBe('1 kΩ')

    // Invalid input turns red and is not saved
    await resInput.setValue('10 Hz')
    await resInput.trigger('blur')
    expect(resInput.attributes('aria-invalid')).toBe('true')
    expect(store.project.parts[0]?.properties.resistance).toBeUndefined()

    // Valid SI prefix parses and saves
    await resInput.setValue('4.7k')
    await resInput.trigger('blur')
    expect(resInput.attributes('aria-invalid')).toBe('false')
    expect(store.project.parts[0]?.properties.resistance).toBe(4700)
    await wrapper.setProps({ part: store.project.parts[0]! })
    expect(resInput.element.value).toBe('4.7 kΩ')

    store.undo()
    expect(store.project.parts[0]?.properties.resistance).toBeUndefined()
  })

  it('toggles boolean switch and renders read-only hardware facts (pin count, fidelity, max voltage)', async () => {
    const store = useProjectStore()
    store.run('add_part', { id: 'c-1', partId: 'cap_elec_100uf', name: 'Cap 1' })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[0]! },
    })

    // Read-only hardware facts shown
    expect(wrapper.text()).toContain('Max voltage')
    expect(wrapper.text()).toContain('16 V')
    expect(wrapper.text()).toContain('Pin count')
    expect(wrapper.text()).toContain('Fidelity')
    expect(wrapper.text()).toContain('behavioural')

    const polarizedSwitch = wrapper.get('button[aria-label="Polarized"]')
    await polarizedSwitch.trigger('click')
    expect(store.project.parts[0]?.properties.polarized).toBe(false)

    store.undo()
    expect(store.project.parts[0]?.properties.polarized).toBeUndefined()
  })

  it('saves and clears custom pin labels via set_pin_label and tracks pin hover highlight', async () => {
    const projectStore = useProjectStore()
    const editorStore = useEditorStore()
    projectStore.run('add_part', { id: 'dht-1', partId: 'dht22', name: 'DHT22 1' })

    const wrapper = mount(PartInspector, {
      props: { part: projectStore.project.parts[0]! },
    })

    const dataInput = wrapper.get<HTMLInputElement>('input[aria-label="Pin DATA label"]')
    await dataInput.setValue('Living room sensor')
    await dataInput.trigger('blur')
    expect(projectStore.project.parts[0]?.pinLabels.DATA).toBe('Living room sensor')

    // Undo restores empty label
    projectStore.undo()
    expect(projectStore.project.parts[0]?.pinLabels.DATA).toBeUndefined()

    // Hovering pin row sets editorStore.hoveredPin; leaving clears it
    const pinRow = dataInput.element.closest('li')!
    pinRow.dispatchEvent(new MouseEvent('mouseenter'))
    expect(editorStore.hoveredPin).toEqual({ partInstanceId: 'dht-1', pinId: 'DATA' })
    pinRow.dispatchEvent(new MouseEvent('mouseleave'))
    expect(editorStore.hoveredPin).toBeNull()
  })

  it('duplicates part 2 cm to the side as LED 2 and deletes via bottom actions with undo', async () => {
    const projectStore = useProjectStore()
    const editorStore = useEditorStore()
    projectStore.run('add_part', {
      id: 'led-1',
      partId: 'led_5mm',
      name: 'LED 1',
      transform: { position: [0.02, 0, 0.01], rotation: [0, 0, 0, 1], scale: 1 },
    })
    projectStore.run('set_part_property', { id: 'led-1', key: 'color', value: 'green' })
    editorStore.selectPart('led-1')

    const wrapper = mount(PartInspector, {
      props: { part: projectStore.project.parts[0]! },
    })

    // Duplicate
    const duplicateBtn = wrapper.findAll('button').find((b) => b.text() === 'Duplicate')!
    await duplicateBtn.trigger('click')

    expect(projectStore.project.parts).toHaveLength(2)
    const copy = projectStore.project.parts[1]!
    expect(copy.name).toBe('LED 2')
    expect(copy.transform.position[0]).toBeCloseTo(0.04, 6)
    expect(copy.properties.color).toBe('green')
    expect(editorStore.selectedPartId).toBe(copy.id)

    // Undo removes duplicate in one step
    projectStore.undo()
    expect(projectStore.project.parts).toHaveLength(1)

    // Delete removes the part and undo brings it back
    const deleteBtn = wrapper.findAll('button').find((b) => b.text() === 'Delete')!
    await deleteBtn.trigger('click')
    expect(projectStore.project.parts).toHaveLength(0)
    expect(editorStore.selectedPartId).toBeNull()

    projectStore.undo()
    expect(projectStore.project.parts).toHaveLength(1)
  })

  it('renders choice dropdown and falls back to read-only for unknown override keys', async () => {
    const store = useProjectStore()
    store.run('add_part', { id: 'b-1', partId: 'buzzer_active', name: 'Buzzer 1' })
    store.run('set_part_property', { id: 'b-1', key: 'custom_batch_code', value: 'LOT-42' })

    const wrapper = mount(PartInspector, {
      props: { part: store.project.parts[0]! },
    })

    // Choice trigger renders for `kind` ("Buzzer type")
    const trigger = wrapper.get('button[aria-label="Buzzer type"]')
    expect(trigger.text()).toContain('Active')

    // Unknown key renders as a plain read-only fact row
    expect(wrapper.text()).toContain('Custom batch code')
    expect(wrapper.text()).toContain('LOT-42')
  })
})
