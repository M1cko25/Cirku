import { describe, expect, it } from 'vitest'
import { createMockPlatform } from '@cirku/ui'
import { collectDiagnostics } from './diagnosticsService'

describe('diagnosticsService', () => {
  it('combines platform metadata and webview check results', async () => {
    const platform = createMockPlatform()
    const snapshot = await collectDiagnostics(platform, async () => [
      { name: 'WebGL 2', ok: true, detail: 'Mock GPU' },
      { name: 'SharedArrayBuffer', ok: false, detail: 'optional' },
    ])
    expect(snapshot.platformKind).toBe('mock')
    expect(snapshot.appVersion).toBeTruthy()
    expect(snapshot.checks).toHaveLength(2)
    expect(snapshot.checks[0]?.ok).toBe(true)
    expect(snapshot.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  })
})
