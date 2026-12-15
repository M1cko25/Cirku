import type { CheckResult } from '@/diagnostics/webviewCheck'

export type { CheckResult }

export interface DiagnosticsSnapshot {
  appVersion: string
  platformKind: 'desktop' | 'mock'
  checks: CheckResult[]
  checkedAt: string
}
