import { describe, expect, it, vi } from 'vitest'
import type { CrashReport, PrivacyChoice, TelemetryProvider, UsageEvent } from '@/types/privacy'
import { DEFAULT_PRIVACY, loadPrivacy, parsePrivacy, savePrivacy } from './consent'
import { cleanProps, createTelemetry, readTelemetryConfig, scrubText } from './telemetry'

function setup(
  consent: PrivacyChoice,
  config = { crashEndpoint: 'https://c.example/x', analyticsEndpoint: 'https://a.example/x' },
) {
  const crashes: CrashReport[] = []
  const events: UsageEvent[] = []
  const provider: TelemetryProvider = {
    sendCrash: (_e, r) => (crashes.push(r), Promise.resolve()),
    sendEvent: (_e, ev) => (events.push(ev), Promise.resolve()),
  }
  const t = createTelemetry({
    config,
    getConsent: () => consent,
    appVersion: () => '1.2.3',
    os: 'win',
    provider,
  })
  return { t, crashes, events }
}

describe('telemetry (ADR-069: nothing is sent before the user says yes)', () => {
  it('sends nothing with the default answer', () => {
    const { t, crashes, events } = setup(DEFAULT_PRIVACY)
    t.captureError(new Error('boom'))
    t.track('app_started')
    expect(crashes).toEqual([])
    expect(events).toEqual([])
    expect(t.isActive('crash')).toBe(false)
  })

  it('sends nothing when the switch is on but no endpoint is set (the repository default)', () => {
    const { t, crashes, events } = setup(
      { asked: true, crashReports: true, usageStats: true },
      { crashEndpoint: '', analyticsEndpoint: '' },
    )
    t.captureError(new Error('boom'))
    t.track('app_started')
    expect(crashes).toEqual([])
    expect(events).toEqual([])
  })

  it('the default config reads empty endpoints', () => {
    expect(readTelemetryConfig({})).toMatchObject({ crashEndpoint: '', analyticsEndpoint: '' })
    expect(readTelemetryConfig({ VITE_CRASH_ENDPOINT: ' https://x ' }).crashEndpoint).toBe(
      'https://x',
    )
  })

  it('each switch only enables its own kind', () => {
    const a = setup({ asked: true, crashReports: true, usageStats: false })
    a.t.captureError(new Error('boom'), 'ui')
    a.t.track('app_started')
    expect(a.crashes).toHaveLength(1)
    expect(a.events).toHaveLength(0)
    const b = setup({ asked: true, crashReports: false, usageStats: true })
    b.t.captureError(new Error('boom'))
    b.t.track('project_from_template', { template: 'greenhouse' })
    expect(b.crashes).toHaveLength(0)
    expect(b.events[0]).toMatchObject({
      name: 'project_from_template',
      props: { template: 'greenhouse' },
    })
  })

  it('shortens user names in paths and does not repeat the same error', () => {
    const { t, crashes } = setup({ asked: true, crashReports: true, usageStats: false })
    const err = new Error('failed at C:\\Users\\Ann Lee\\proj\\a.ts')
    err.stack = 'Error\n at x (/home/bob/app/b.ts:1:1)\n at y (C:\\Users\\Ann\\z.ts:2:2)'
    t.captureError(err)
    t.captureError(err)
    expect(crashes).toHaveLength(1)
    expect(crashes[0]!.stack).toContain('/home/~/app')
    expect(crashes[0]!.stack).not.toContain('bob')
    expect(crashes[0]!.stack).not.toContain('Ann')
    expect(scrubText('C:\\Users\\Zed\\a')).toBe('C:\\Users\\~\\a')
  })

  it('keeps event props to short plain values', () => {
    expect(cleanProps({ a: 'x'.repeat(100), b: 2, c: true, d: { nested: 1 } as never })).toEqual({
      a: 'x'.repeat(64),
      b: 2,
      c: true,
    })
  })

  it('provider failures never throw', async () => {
    const provider: TelemetryProvider = {
      sendCrash: vi.fn().mockRejectedValue(new Error('offline')),
      sendEvent: vi.fn().mockRejectedValue(new Error('offline')),
    }
    const t = createTelemetry({
      config: { crashEndpoint: 'https://c', analyticsEndpoint: 'https://a' },
      getConsent: () => ({ asked: true, crashReports: true, usageStats: true }),
      appVersion: () => '1',
      os: 'win',
      provider,
    })
    expect(() => (t.captureError(new Error('x')), t.track('app_started'))).not.toThrow()
    await Promise.resolve()
  })
})

describe('consent storage', () => {
  it('defaults to off, round-trips and survives garbage', () => {
    expect(parsePrivacy(null)).toEqual(DEFAULT_PRIVACY)
    expect(parsePrivacy('{bad')).toEqual(DEFAULT_PRIVACY)
    expect(parsePrivacy('{"asked":true,"crashReports":"yes"}')).toEqual({
      asked: true,
      crashReports: false,
      usageStats: false,
    })
    const mem = new Map<string, string>()
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    }
    savePrivacy({ asked: true, crashReports: true, usageStats: false }, storage)
    expect(loadPrivacy(storage)).toEqual({ asked: true, crashReports: true, usageStats: false })
  })
})
