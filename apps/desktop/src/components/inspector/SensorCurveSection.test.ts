import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { useProjectStore } from '@/stores/project'
import SensorCurveSection from './SensorCurveSection.vue'

describe('SensorCurveSection (8.4)', () => {
  beforeEach(() => setActivePinia(createPinia()))

  function setup(partId = 'dht22') {
    const store = useProjectStore()
    store.run('add_part', { id: 's-1', partId, name: 'Sensor' })
    const wrapper = mount(SensorCurveSection, { props: { part: store.project.parts[0]! } })
    return { store, wrapper }
  }

  it('offers one curve per field and saves a preset in the project', async () => {
    const { store, wrapper } = setup()
    expect(wrapper.find('select[aria-label="Temperature curve"]').exists()).toBe(true)
    expect(wrapper.find('select[aria-label="Humidity curve"]').exists()).toBe(true)
    await wrapper.get('select[aria-label="Temperature curve"]').setValue('dayNight')
    expect(store.project.sensorCurves).toEqual([
      {
        partInstanceId: 's-1',
        field: 'temperatureC',
        curve: { kind: 'dayNight', min: 18, max: 30, peakHour: 14 },
        dayLengthSec: 86400,
      },
    ])
    await wrapper.setProps({ part: store.project.parts[0]! })
    await wrapper.get('select[aria-label="Temperature curve speed"]').setValue('600')
    expect(store.project.sensorCurves![0]!.dayLengthSec).toBe(600)
    const max = wrapper.findAll('input[type="number"]')[1]!
    await max.setValue('35')
    await max.trigger('change')
    expect(store.project.sensorCurves![0]!.curve).toMatchObject({ max: 35 })
    expect(wrapper.find('svg polyline').attributes('points')).toBeTruthy()
    await wrapper.get('select[aria-label="Temperature curve"]').setValue('none')
    expect(store.project.sensorCurves).toBeUndefined()
  })

  it('shows nothing for parts without sensor fields, and no slider while stopped', () => {
    expect(setup('led_5mm').wrapper.find('section').exists()).toBe(false)
    setActivePinia(createPinia())
    expect(setup('soil_module').wrapper.find('input[type="range"]').exists()).toBe(false)
  })
})
