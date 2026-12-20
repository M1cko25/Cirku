import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CrashReport } from '@/types/privacy'
import { buildSentryEnvelope, parseSentryDsn, parseStack } from './sentry'
import { createTelemetry, readTelemetryConfig } from './telemetry'

const DSN = 'https://abc123@o42.ingest.us.sentry.io/4507'

const report: CrashReport = {
  message: 'boom',
  stack:
    'TypeError: boom\n    at run (tauri://localhost/assets/index-a.js:10:5)\n    at tauri://localhost/assets/index-a.js:20:7',
  source: 'ui',
  appVersion: '0.7.0',
  os: 'Win32',
}

describe('Sentry crash backend', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('parses a DSN into the envelope URL and rejects bad ones', () => {
    expect(parseSentryDsn(DSN)?.envelopeUrl).toBe(
      'https://o42.ingest.us.sentry.io/api/4507/envelope/?sentry_key=abc123&sentry_version=7&sentry_client=cirku-desktop%2F1',
    )
    expect(parseSentryDsn('')).toBeNull()
    expect(parseSentryDsn('not a url')).toBeNull()
    expect(parseSentryDsn('http://abc@o42.ingest.sentry.io/1')).toBeNull()
    expect(parseSentryDsn('https://o42.ingest.sentry.io/1')).toBeNull()
  })

  it('the config uses Sentry only when a DSN is set, and a custom endpoint wins', () => {
    expect(readTelemetryConfig({}).crashEndpoint).toBe('')
    expect(readTelemetryConfig({ VITE_SENTRY_DSN: DSN })).toMatchObject({ crashBackend: 'sentry' })
    expect(
      readTelemetryConfig({ VITE_SENTRY_DSN: DSN, VITE_CRASH_ENDPOINT: 'https://x' }),
    ).toMatchObject({ crashEndpoint: 'https://x', crashBackend: 'http' })
  })

  it('parses V8 and WebKit stacks oldest-first', () => {
    expect(parseStack(report.stack)).toEqual([
      {
        function: undefined,
        filename: 'tauri://localhost/assets/index-a.js',
        lineno: 20,
        colno: 7,
        in_app: true,
      },
      {
        function: 'run',
        filename: 'tauri://localhost/assets/index-a.js',
        lineno: 10,
        colno: 5,
        in_app: true,
      },
    ])
    expect(parseStack('go@tauri://localhost/a.js:1:2')[0]).toMatchObject({
      function: 'go',
      lineno: 1,
    })
  })

  it('builds an envelope with only the scrubbed report and no IP', () => {
    const env = buildSentryEnvelope(report, {
      environment: 'production',
      now: new Date('2026-12-20T00:00:00Z'),
      id: 'f'.repeat(32),
    })
    const [header, item, eventLine] = env.trim().split('\n')
    expect(JSON.parse(header!)).toEqual({
      event_id: 'f'.repeat(32),
      sent_at: '2026-12-20T00:00:00.000Z',
    })
    expect(JSON.parse(item!)).toEqual({ type: 'event' })
    const event = JSON.parse(eventLine!)
    expect(event).toMatchObject({
      release: 'cirku@0.7.0',
      environment: 'production',
      user: { ip_address: null },
      exception: { values: [{ type: 'TypeError', value: 'boom' }] },
    })
    expect(event.breadcrumbs).toBeUndefined()
    expect(event.request).toBeUndefined()
  })

  it('sends nothing until the user turns crash reports on, then posts one envelope', () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response()))
    vi.stubGlobal('fetch', fetchMock)
    let consent = { asked: true, crashReports: false, usageStats: false }
    const t = createTelemetry({
      config: readTelemetryConfig({ VITE_SENTRY_DSN: DSN }),
      getConsent: () => consent,
      appVersion: () => '0.7.0',
      os: 'Win32',
    })
    t.captureError(new Error('first'))
    expect(fetchMock).not.toHaveBeenCalled()
    consent = { ...consent, crashReports: true }
    t.captureError(new Error('second'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toContain('o42.ingest.us.sentry.io/api/4507/envelope/')
    expect(init.credentials).toBe('omit')
    expect(String(init.body)).toContain('"value":"second"')
  })
})
