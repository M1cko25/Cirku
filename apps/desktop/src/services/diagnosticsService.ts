import type { Platform } from '@cirku/ui'
import { runWebviewCheck, type CheckResult } from '@/diagnostics/webviewCheck'
import type { DiagnosticsSnapshot } from '@/types/diagnostics'

export async function collectDiagnostics(
  platform: Platform,
  runChecks: () => Promise<CheckResult[]> = runWebviewCheck,
): Promise<DiagnosticsSnapshot> {
  const [appVersion, checks] = await Promise.all([platform.appVersion(), runChecks()])
  return {
    appVersion,
    platformKind: platform.kind,
    checks,
    checkedAt: new Date().toISOString(),
  }
}
