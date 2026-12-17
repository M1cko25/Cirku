import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import type { SimPacketRow } from '@/sim/simTypes'
import { useNetworkStore } from '@/stores/network'
import {
  filterPackets,
  formatDelay,
  formatPacketTime,
  payloadHex,
  payloadText,
} from '@/services/packetFormat'
import PacketInspectorPanel from './PacketInspectorPanel.vue'

const enc = (s: string) => [...new TextEncoder().encode(s)]

function row(seq: number, over: Partial<SimPacketRow> = {}): SimPacketRow {
  return {
    seq,
    sentNs: BigInt(seq) * 1_000_000_000n + 250_000_000n,
    deliveredNs: BigInt(seq) * 1_000_000_000n + 262_500_000n,
    from: 'esp32-1',
    to: 'broker',
    type: 'MQTT',
    summary: `PUBLISH room/temp`,
    size: 42,
    retransmits: 0,
    detail: { topic: 'room/temp', payload: enc('23.5'), qos: 1, retained: true },
    ...over,
  }
}

const sample: SimPacketRow[] = [
  row(1),
  row(2, {
    type: 'HTTP',
    from: 'pi-1',
    to: 'api.local',
    summary: 'GET /status',
    detail: {
      method: 'GET',
      url: 'http://api.local/status',
      status: 200,
      headers: { 'Content-Type': 'application/json' },
      payload: enc('{"ok":true}'),
    },
  }),
  row(3, { deliveredNs: null, detail: { topic: 'room/light', payload: enc('on') } }),
  row(4, { type: 'WIFI', to: 'router-1', summary: 'associate', detail: undefined }),
]

function setup(rows: SimPacketRow[] = sample) {
  setActivePinia(createPinia())
  const network = useNetworkStore()
  network.packets = rows
  const wrapper = mount(PacketInspectorPanel)
  return { network, wrapper }
}

describe('packetFormat', () => {
  it('formats time, delay, payload text and hex', () => {
    expect(formatPacketTime(61_234_000_000n)).toBe('01:01.234')
    expect(formatDelay(row(1))).toBe('12.5')
    expect(formatDelay(row(1, { deliveredNs: null }))).toBe('—')
    expect(payloadText([0x68, 0x69, 0x01])).toBe('hi·')
    expect(payloadHex(enc('AB'))).toBe(`0000  41 42${' '.repeat(42)}  AB`)
  })

  it('filters by query and type', () => {
    expect(filterPackets(sample, { query: 'light', types: new Set() }).map((r) => r.seq)).toEqual([
      3,
    ])
    expect(filterPackets(sample, { query: '', types: new Set(['HTTP']) }).map((r) => r.seq)).toEqual(
      [2],
    )
  })
})

describe('PacketInspectorPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('lists packets with time, topic or URL and delay; failed rows are red', () => {
    const { wrapper } = setup()
    const rows = wrapper.findAll('[role="row"]')
    expect(rows).toHaveLength(4)
    expect(rows[0]!.text()).toContain('00:01.250')
    expect(rows[0]!.text()).toContain('room/temp')
    expect(rows[0]!.text()).toContain('12.5')
    expect(rows[1]!.text()).toContain('GET http://api.local/status')
    expect(rows[2]!.attributes('data-failed')).toBe('true')
    expect(rows[2]!.classes()).toContain('text-status-error')
    expect(rows[0]!.attributes('data-failed')).toBeUndefined()
  })

  it('filters with the text box and type chips', async () => {
    const { wrapper } = setup()
    await wrapper.get('input[aria-label="Filter packets"]').setValue('pi-1')
    expect(wrapper.findAll('[role="row"]').map((r) => r.attributes('data-seq'))).toEqual(['2'])
    await wrapper.get('input[aria-label="Filter packets"]').setValue('')

    const wifi = wrapper.findAll('button').find((b) => b.text() === 'WIFI')!
    await wifi.trigger('click')
    expect(wifi.attributes('aria-pressed')).toBe('true')
    expect(wrapper.findAll('[role="row"]').map((r) => r.attributes('data-seq'))).toEqual(['4'])
    const mqtt = wrapper.findAll('button').find((b) => b.text() === 'MQTT')!
    await mqtt.trigger('click')
    expect(wrapper.findAll('[role="row"]')).toHaveLength(3)
  })

  it('Pause toggles the store and Clear empties it', async () => {
    const { wrapper, network } = setup()
    const pause = wrapper.findAll('button').find((b) => b.text() === 'Pause')!
    await pause.trigger('click')
    expect(network.paused).toBe(true)
    expect(wrapper.text()).toContain('Resume')

    await wrapper.get('button[aria-label="Clear packets"]').trigger('click')
    expect(network.packets).toEqual([])
    expect(wrapper.findAll('[role="row"]')).toHaveLength(0)
  })

  it('opens a details pane with text, hex, QoS, retained and HTTP fields', async () => {
    const { wrapper } = setup()
    await wrapper.findAll('[role="row"]')[0]!.trigger('click')
    const pane = wrapper.get('aside[aria-label="Packet details"]')
    expect(pane.text()).toContain('QoS')
    expect(pane.text()).toContain('Retained')
    expect(pane.text()).toContain('yes')
    expect(pane.get('[data-testid="payload-text"]').text()).toBe('23.5')
    expect(pane.get('[data-testid="payload-hex"]').text()).toContain('32 33 2e 35')

    await wrapper.findAll('[role="row"]')[1]!.trigger('click')
    const http = wrapper.get('aside[aria-label="Packet details"]').text()
    expect(http).toContain('Method')
    expect(http).toContain('GET')
    expect(http).toContain('200')
    expect(http).toContain('Content-Type:')
    expect(http).toContain('application/json')

    await wrapper.findAll('[role="row"]')[2]!.trigger('click')
    expect(wrapper.get('aside').text()).toContain('Not delivered')

    await wrapper.get('button[aria-label="Close packet details"]').trigger('click')
    expect(wrapper.find('aside').exists()).toBe(false)
  })

  it('renders only a window of rows for large captures', () => {
    const many = Array.from({ length: 5000 }, (_, i) => row(i + 1))
    const { wrapper } = setup(many)
    const rendered = wrapper.findAll('[role="row"]').length
    expect(rendered).toBeGreaterThan(0)
    expect(rendered).toBeLessThan(100)
    expect(wrapper.get('[data-testid="packet-count"]').text()).toBe('5000')
  })
})
