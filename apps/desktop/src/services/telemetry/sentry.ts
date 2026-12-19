import type { CrashReport } from '@/types/privacy'

/**
 * Sentry as the crash-report backend (ADR-075 follow-up).
 *
 * No Sentry SDK on purpose: the SDK hooks fetch, console and navigation on its own, which would
 * collect more than PRIVACY.md promises. Instead the already-scrubbed {@link CrashReport} is
 * turned into one Sentry envelope and posted to the project's ingest endpoint. Nothing else is
 * sent: no breadcrumbs, no user, no IP (`user.ip_address` is null), no request data.
 *
 * The DSN is read at build time from `VITE_SENTRY_DSN` (set from a GitHub Actions secret in the
 * release workflow). Without it, crash reports stay off even when the user's switch is on.
 */

export interface SentryDsn {
  readonly publicKey: string
  readonly host: string
  readonly projectId: string
  /** `https://<host>/api/<project>/envelope/?sentry_key=...&sentry_version=7` */
  readonly envelopeUrl: string
}

/** Parses `https://<key>@<host>/<projectId>`; returns null for anything else. */
export function parseSentryDsn(dsn: string): SentryDsn | null {
  const raw = dsn.trim()
  if (!raw) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  const projectId = url.pathname.replace(/^\/+|\/+$/g, '')
  if (url.protocol !== 'https:' || !url.username || !/^\d+$/.test(projectId)) return null
  const publicKey = decodeURIComponent(url.username)
  const host = url.host
  const envelopeUrl =
    `https://${host}/api/${projectId}/envelope/` +
    `?sentry_key=${encodeURIComponent(publicKey)}&sentry_version=7&sentry_client=cirku-desktop%2F1`
  return { publicKey, host, projectId, envelopeUrl }
}

export interface StackFrame {
  function?: string
  filename?: string
  lineno?: number
  colno?: number
  in_app: boolean
}

/**
 * Parses V8 (WebView2, Chromium) and JavaScriptCore/WebKit (macOS, Linux) stack lines.
 * Sentry wants frames oldest-first, so the result is reversed.
 */
export function parseStack(stack: string): StackFrame[] {
  const frames: StackFrame[] = []
  for (const line of stack.split('\n').slice(0, 50)) {
    const v8 = /^\s*at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?\s*$/.exec(line)
    const jsc = v8 ? null : /^\s*(.*?)@(.+?):(\d+):(\d+)\s*$/.exec(line)
    const m = v8 ?? jsc
    if (!m) continue
    const filename = m[2]!
    frames.push({
      function: m[1] || undefined,
      filename,
      lineno: Number(m[3]),
      colno: Number(m[4]),
      in_app: !/node_modules|\/deps\//.test(filename),
    })
  }
  return frames.reverse()
}

function eventId(random: () => number = Math.random): string {
  let id = ''
  for (let i = 0; i < 32; i++) id += Math.floor(random() * 16).toString(16)
  return id
}

export interface EnvelopeOptions {
  readonly environment: string
  readonly now?: Date
  readonly id?: string
}

/** Builds the three-line Sentry envelope for one crash report. */
export function buildSentryEnvelope(report: CrashReport, options: EnvelopeOptions): string {
  const now = options.now ?? new Date()
  const id = options.id ?? eventId()
  const firstLine = report.stack.split('\n')[0] ?? ''
  const type = /^([A-Za-z_$][\w$]*(?:Error|Exception)?):/.exec(firstLine)?.[1] ?? 'Error'
  const frames = parseStack(report.stack)
  const event = {
    event_id: id,
    timestamp: now.toISOString(),
    platform: 'javascript',
    level: 'error',
    logger: report.source,
    release: `cirku@${report.appVersion}`,
    environment: options.environment,
    tags: { source: report.source, os: report.os },
    contexts: { os: { name: report.os }, app: { app_version: report.appVersion } },
    // Tell Sentry not to infer or store the sender's IP address.
    user: { ip_address: null },
    exception: {
      values: [
        {
          type,
          value: report.message,
          ...(frames.length ? { stacktrace: { frames } } : {}),
          mechanism: {
            type: report.source === 'manual' ? 'generic' : report.source,
            handled: false,
          },
        },
      ],
    },
  }
  const header = { event_id: id, sent_at: now.toISOString() }
  return `${JSON.stringify(header)}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}\n`
}

/**
 * Posts one envelope. `text/plain` plus the key in the query string keeps this a "simple"
 * cross-origin request (no preflight), which Sentry's ingest accepts from any origin.
 */
export async function sendSentryCrash(
  envelopeUrl: string,
  report: CrashReport,
  environment: string,
): Promise<void> {
  await fetch(envelopeUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: buildSentryEnvelope(report, { environment }),
    credentials: 'omit',
    keepalive: true,
  })
}
