import { defineStore } from 'pinia'
import { ref } from 'vue'
import { usePlatform } from '@cirku/ui'
import { loadPrivacy, savePrivacy } from '@/services/telemetry/consent'
import {
  createTelemetry,
  readTelemetryConfig,
  type Telemetry,
} from '@/services/telemetry/telemetry'
import type { PrivacyChoice, TelemetryEventName, TelemetryProps } from '@/types/privacy'

/** Crash reports and usage stats (ADR-069): both off until the user says yes. */
export const usePrivacyStore = defineStore('privacy', () => {
  const choice = ref<PrivacyChoice>(loadPrivacy())
  const config = readTelemetryConfig()
  let version = 'unknown'
  let telemetry: Telemetry | null = null

  function engine(): Telemetry {
    telemetry ??= createTelemetry({
      config,
      getConsent: () => choice.value,
      appVersion: () => version,
      os: typeof navigator === 'undefined' ? 'unknown' : navigator.platform || 'unknown',
      environment: import.meta.env.MODE,
    })
    return telemetry
  }

  function update(next: Partial<PrivacyChoice>) {
    choice.value = { ...choice.value, ...next, asked: true }
    savePrivacy(choice.value)
  }

  /** The first-launch card: keeps whatever is chosen; skipping the tour keeps both off. */
  function answerFirstLaunch(next: Pick<PrivacyChoice, 'crashReports' | 'usageStats'>) {
    update(next)
  }

  /** Hooks the global error handlers. Safe to call always: reports pass the consent check. */
  function install() {
    const platform = usePlatform()
    void platform
      .appVersion()
      .then((v) => (version = v))
      .catch(() => undefined)
    window.addEventListener('error', (e) => engine().captureError(e.error ?? e.message, 'ui'))
    window.addEventListener('unhandledrejection', (e) => engine().captureError(e.reason, 'promise'))
    engine().track('app_started')
  }

  return {
    choice,
    /** False when no endpoint is configured: switches are saved but nothing can be sent. */
    endpointsConfigured: config.crashEndpoint !== '' || config.analyticsEndpoint !== '',
    update,
    answerFirstLaunch,
    install,
    captureError: (e: unknown) => engine().captureError(e),
    track: (name: TelemetryEventName, props?: TelemetryProps) => engine().track(name, props),
  }
})
