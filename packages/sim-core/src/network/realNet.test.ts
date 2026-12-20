import { describe, expect, it } from 'vitest'
import {
  RateLimiter,
  findHostRule,
  isLocalHost,
  parseHttpUrl,
  routeFor,
  type RealNetPolicy,
} from './realNet'

const policy: RealNetPolicy = {
  enabled: true,
  defaultRoute: 'mock',
  hosts: [
    { host: 'myapp.com', route: 'real' },
    { host: '*.hivemq.com', route: 'real' },
    { host: 'localhost:3000', route: 'real' },
    { host: 'localhost', route: 'mock' },
  ],
}

describe('real network routing (8.1)', () => {
  it('is all mock while the switch is off', () => {
    expect(routeFor({ ...policy, enabled: false }, 'myapp.com', 443)).toBe('mock')
  })

  it('uses host rules, most specific first, then the default route', () => {
    expect(routeFor(policy, 'MyApp.com', 443)).toBe('real')
    expect(routeFor(policy, 'broker.hivemq.com', 1883)).toBe('real')
    expect(routeFor(policy, 'localhost', 3000)).toBe('real')
    expect(routeFor(policy, 'localhost', 8080)).toBe('mock')
    expect(routeFor(policy, 'other.org', 80)).toBe('mock')
    expect(routeFor({ ...policy, defaultRoute: 'real' }, 'other.org', 80)).toBe('real')
    expect(findHostRule(policy, 'hivemq.com', 1883)).toBeNull()
  })

  it('keeps Cirku names and hosts the simulation knows simulated', () => {
    const all: RealNetPolicy = { enabled: true, defaultRoute: 'real', hosts: [] }
    expect(routeFor(all, 'broker.cirku.local', 1883)).toBe('mock')
    expect(routeFor(all, 'api.cirku.local', 80)).toBe('mock')
    expect(routeFor(all, '192.168.1.100', 80, true)).toBe('mock')
    expect(routeFor(all, '192.168.1.100', 80, false)).toBe('real')
  })

  it('knows localhost and LAN addresses (8.3)', () => {
    for (const h of ['localhost', '127.0.0.1', '10.0.0.5', '192.168.1.20', '172.20.0.1']) {
      expect(isLocalHost(h)).toBe(true)
    }
    for (const h of ['8.8.8.8', '172.32.0.1', 'myapp.com']) expect(isLocalHost(h)).toBe(false)
  })

  it('parses http and https URLs with default ports', () => {
    expect(parseHttpUrl('https://myapp.com/api?x=1')).toEqual({
      secure: true,
      host: 'myapp.com',
      port: 443,
      path: '/api?x=1',
    })
    expect(parseHttpUrl('http://localhost:3000')).toEqual({
      secure: false,
      host: 'localhost',
      port: 3000,
      path: '/',
    })
    expect(parseHttpUrl('ftp://x')).toBeNull()
  })
})

describe('rate limit (8.6)', () => {
  it('allows a burst of 10 per board, then refills over simulated time', () => {
    const rl = new RateLimiter(10)
    let ok = 0
    for (let i = 0; i < 25; i++) if (rl.take('esp', 0n)) ok++
    expect(ok).toBe(10)
    expect(rl.take('other', 0n)).toBe(true)
    expect(rl.take('esp', 50_000_000n)).toBe(false)
    expect(rl.take('esp', 200_000_000n)).toBe(true)
  })
})
