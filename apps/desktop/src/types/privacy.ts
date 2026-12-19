/** The user's answer to "Help improve Cirku?" (ADR-069). Both switches start off. */
export interface PrivacyChoice {
  /** The first-launch card has been answered (or skipped, which keeps both off). */
  readonly asked: boolean
  readonly crashReports: boolean
  readonly usageStats: boolean
}

export type TelemetryEventName =
  | 'app_started'
  | 'project_from_template'
  | 'tour_finished'
  | 'lesson_finished'
  | 'simulation_started'
  | 'feedback_opened'

/** What an event may carry: short strings, numbers and booleans only, never project content. */
export type TelemetryProps = Record<string, string | number | boolean>

export interface TelemetryConfig {
  /** Where crash reports go. Empty = crash reports are never sent, even when switched on. */
  readonly crashEndpoint: string
  /** Where usage events go. Empty = usage stats are never sent, even when switched on. */
  readonly analyticsEndpoint: string
  /** How crash reports are sent: a Sentry envelope, or Cirku's own JSON POST. Default "http". */
  readonly crashBackend?: 'sentry' | 'http'
}

export interface CrashReport {
  readonly message: string
  readonly stack: string
  readonly source: 'ui' | 'promise' | 'manual'
  readonly appVersion: string
  readonly os: string
}

export interface UsageEvent {
  readonly name: TelemetryEventName
  readonly props: TelemetryProps
  readonly appVersion: string
  readonly os: string
}

/**
 * A reporting backend. The built-in one posts JSON over HTTPS; `sentryProvider` sends crash
 * reports to Sentry (services/telemetry/sentry.ts).
 */
export interface TelemetryProvider {
  sendCrash(endpoint: string, report: CrashReport): Promise<void>
  sendEvent(endpoint: string, event: UsageEvent): Promise<void>
}
