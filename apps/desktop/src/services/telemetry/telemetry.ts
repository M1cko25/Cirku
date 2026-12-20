import type {
  CrashReport,
  PrivacyChoice,
  TelemetryConfig,
  TelemetryEventName,
  TelemetryProps,
  TelemetryProvider,
  UsageEvent,
} from '@/types/privacy'
import { parseSentryDsn, sendSentryCrash } from './sentry'

/**
 * Crash reports and usage stats (step 7.5, ADR-069, ADR-075).
 *
 * Opt-in only: nothing leaves the app unless the matching switch is on AND an endpoint is set.
 * Nothing is set in this repository. Crash reports go to Sentry when the build has
 * `VITE_SENTRY_DSN` (release builds get it from the `SENTRY_DSN` Actions secret); a plain
 * `VITE_CRASH_ENDPOINT` takes priority if set. Usage stats need `VITE_ANALYTICS_ENDPOINT`
 * (see vault/04 Memory/Decisions.md ADR-075 and ADR-078).
 */

export function readTelemetryConfig(
  env: Record<string, unknown> = import.meta.env,
): TelemetryConfig {
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const analyticsEndpoint = text(env.VITE_ANALYTICS_ENDPOINT)
  const custom = text(env.VITE_CRASH_ENDPOINT)
  if (custom) return { crashEndpoint: custom, analyticsEndpoint, crashBackend: 'http' }
  const sentry = parseSentryDsn(text(env.VITE_SENTRY_DSN))
  if (sentry)
    return { crashEndpoint: sentry.envelopeUrl, analyticsEndpoint, crashBackend: 'sentry' }
  return { crashEndpoint: '', analyticsEndpoint, crashBackend: 'http' }
}

/** Removes the user's name from paths ("C:\Users\Ann\x" becomes "C:\Users\~\x") and caps length. */
export function scrubText(text: string, max = 4000): string {
  return text
    .replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s)'"]+/gi, '$1~')
    .replace(/(\/(?:Users|home)\/)[^/\s)'"]+/g, '$1~')
    .slice(0, max)
}

/** Event properties are limited to short strings, numbers and booleans. */
export function cleanProps(props: TelemetryProps): TelemetryProps {
  const out: TelemetryProps = {}
  for (const [k, v] of Object.entries(props).slice(0, 10)) {
    if (typeof v === 'string') out[k] = v.slice(0, 64)
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v
  }
  return out
}

/** The built-in provider: one JSON POST per report, no cookies, no credentials. */
export const httpProvider: TelemetryProvider = {
  async sendCrash(endpoint, report) {
    await post(endpoint, { type: 'crash', ...report })
  },
  async sendEvent(endpoint, event) {
    await post(endpoint, { type: 'event', ...event })
  },
}

/** Crash reports to Sentry (as an envelope), usage events still as plain JSON. */
export function sentryProvider(environment: string): TelemetryProvider {
  return {
    sendCrash: (endpoint, report) => sendSentryCrash(endpoint, report, environment),
    sendEvent: httpProvider.sendEvent,
  }
}

async function post(endpoint: string, body: unknown): Promise<void> {
  await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'omit',
    keepalive: true,
  })
}

export interface TelemetryOptions {
  readonly config: TelemetryConfig
  readonly getConsent: () => PrivacyChoice
  readonly appVersion: () => string
  readonly os: string
  /** Sentry environment tag, e.g. "production" or "development". */
  readonly environment?: string
  readonly provider?: TelemetryProvider
}

export interface Telemetry {
  captureError(error: unknown, source?: CrashReport['source']): void
  track(name: TelemetryEventName, props?: TelemetryProps): void
  /** True when a report of this kind would actually leave the app right now. */
  isActive(kind: 'crash' | 'usage'): boolean
}

export function createTelemetry(options: TelemetryOptions): Telemetry {
  const provider =
    options.provider ??
    (options.config.crashBackend === 'sentry'
      ? sentryProvider(options.environment ?? 'production')
      : httpProvider)
  const crashOn = () => options.getConsent().crashReports && options.config.crashEndpoint !== ''
  const usageOn = () => options.getConsent().usageStats && options.config.analyticsEndpoint !== ''
  // The same error from a render loop must not flood the endpoint.
  const sent = new Set<string>()

  return {
    isActive: (kind) => (kind === 'crash' ? crashOn() : usageOn()),
    captureError(error, source = 'manual') {
      if (!crashOn()) return
      const err = error instanceof Error ? error : new Error(String(error))
      const report: CrashReport = {
        message: scrubText(err.message, 500),
        stack: scrubText(err.stack ?? '', 4000),
        source,
        appVersion: options.appVersion(),
        os: options.os,
      }
      const key = `${report.message}|${report.stack.slice(0, 200)}`
      if (sent.has(key) || sent.size >= 20) return
      sent.add(key)
      void provider.sendCrash(options.config.crashEndpoint, report).catch(() => undefined)
    },
    track(name, props = {}) {
      if (!usageOn()) return
      const event: UsageEvent = {
        name,
        props: cleanProps(props),
        appVersion: options.appVersion(),
        os: options.os,
      }
      void provider.sendEvent(options.config.analyticsEndpoint, event).catch(() => undefined)
    },
  }
}
