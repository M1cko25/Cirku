import { describe, expect, it } from 'vitest'
import { detectOs, orderedDownloads } from './downloads'

describe('download options', () => {
  it('detects the three desktop systems and ignores phones', () => {
    expect(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows')
    expect(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macos')
    expect(detectOs('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux')
    expect(detectOs('Mozilla/5.0 (Linux; Android 14)')).toBeNull()
    expect(detectOs('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBeNull()
  })

  it('puts the visitor system first and keeps all three', () => {
    expect(orderedDownloads('linux').map((d) => d.os)).toEqual(['linux', 'windows', 'macos'])
    expect(orderedDownloads(null)).toHaveLength(3)
  })
})
