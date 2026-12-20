import { describe, expect, it } from 'vitest'
import type { ProjectDocument } from '@cirku/project-format'
import {
  clearForeignRealNetwork,
  countRealRows,
  isCirkuHost,
  normalizeHost,
  realHostsFromPackets,
} from './settings'

describe('realNet settings helpers', () => {
  it('normalises typed hosts', () => {
    expect(normalizeHost(' HTTPS://User@MyApp.com:8443/a?b ')).toBe('myapp.com:8443')
    expect(normalizeHost('   ')).toBeNull()
    expect(isCirkuHost('api.cirku.local:80')).toBe(true)
    expect(isCirkuHost('myapp.com')).toBe(false)
  })

  it('collects hosts and counts rows with detail.real', () => {
    const base = { sentNs: 0n, deliveredNs: 1n, summary: '', size: 1, retransmits: 0 }
    const rows = [
      {
        ...base,
        seq: 1,
        from: 'e',
        to: 'x',
        type: 'HTTP',
        detail: { url: 'http://localhost:3000/a', real: true },
      },
      {
        ...base,
        seq: 2,
        from: 'e',
        to: 'broker.hivemq.com:1883',
        type: 'MQTT',
        detail: { real: true },
      },
      { ...base, seq: 3, from: 'e', to: 'b', type: 'MQTT', detail: { topic: 't' } },
      {
        ...base,
        seq: 4,
        from: 'x',
        to: 'e',
        type: 'HTTP',
        detail: { url: 'http://localhost:3000/a', status: 200, real: true, incoming: true },
      },
    ]
    expect(realHostsFromPackets(rows)).toEqual([
      { host: 'localhost:3000', kind: 'HTTP' },
      { host: 'broker.hivemq.com:1883', kind: 'MQTT' },
    ])
    expect(countRealRows(rows)).toBe(2)
  })

  it('clears the switch and Always answers of a project from someone else', () => {
    const doc = {
      realNetwork: {
        enabled: true,
        defaultRoute: 'real',
        hosts: [{ host: 'myapp.com', route: 'real', allowed: true }],
        secretNames: ['KEY'],
      },
    } as unknown as ProjectDocument
    const { doc: out, changed } = clearForeignRealNetwork(doc)
    expect(changed).toBe(true)
    expect(out.realNetwork).toEqual({
      enabled: false,
      defaultRoute: 'real',
      hosts: [{ host: 'myapp.com', route: 'real' }],
      secretNames: ['KEY'],
    })
    const none = { realNetwork: undefined } as unknown as ProjectDocument
    expect(clearForeignRealNetwork(none)).toEqual({ doc: none, changed: false })
  })
})
