import { describe, expect, it } from 'vitest'
import { DEFAULT_SHARE_BASE_URL, shareUrl } from './shareService'

describe('shareUrl', () => {
  it('appends the slug to a query-style base (GitHub Pages viewer)', () => {
    expect(shareUrl('Ab3dEf7hJk9m', 'https://m1cko25.github.io/Cirku/p/?s=')).toBe(
      'https://m1cko25.github.io/Cirku/p/?s=Ab3dEf7hJk9m',
    )
  })

  it('treats any other base as a folder', () => {
    expect(shareUrl('Ab3dEf7hJk9m', 'http://127.0.0.1:4321/p')).toBe(
      'http://127.0.0.1:4321/p/Ab3dEf7hJk9m',
    )
    expect(shareUrl('Ab3dEf7hJk9m', 'https://example.org/p/')).toBe(
      'https://example.org/p/Ab3dEf7hJk9m',
    )
  })

  it('defaults to the web viewer on GitHub Pages', () => {
    expect(DEFAULT_SHARE_BASE_URL).toBe('https://m1cko25.github.io/Cirku/p/?s=')
    expect(shareUrl('Ab3dEf7hJk9m', '')).toBe(`${DEFAULT_SHARE_BASE_URL}Ab3dEf7hJk9m`)
  })
})
