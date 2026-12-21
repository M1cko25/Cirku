import { describe, expect, it, vi } from 'vitest'
import { deepLink, detectOs, fetchShare, MESSAGES, slugFromLocation, thumbnailUrl } from './share'

describe('share landing page', () => {
  it('reads the slug from /p/<slug> or ?s=', () => {
    expect(slugFromLocation('/p/AbCdEf123456', '')).toBe('AbCdEf123456')
    expect(slugFromLocation('/p/AbCdEf123456/', '')).toBe('AbCdEf123456')
    expect(slugFromLocation('/Cirku/p/', '?s=AbCdEf123456')).toBe('AbCdEf123456')
    expect(slugFromLocation('/', '?s=AbCdEf123456')).toBe('AbCdEf123456')
    expect(slugFromLocation('/p/<script>', '')).toBeNull()
    expect(slugFromLocation('/', '')).toBeNull()
  })

  it('builds the deep link and thumbnail URL', () => {
    expect(deepLink('AbCdEf123456')).toBe('cirku://open/AbCdEf123456')
    expect(thumbnailUrl('http://x/', 'u1/p1.png', '2026')).toBe(
      'http://x/storage/v1/object/public/thumbnails/u1/p1.png?v=2026',
    )
    expect(thumbnailUrl('http://x', null)).toBeNull()
  })

  it('detects the OS', () => {
    expect(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows')
    expect(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('macos')
    expect(detectOs('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux')
    expect(detectOs('Mozilla/5.0 (Linux; Android 14)')).toBeNull()
  })

  it('fetches the share from the Edge Function with only the publishable key', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ title: 'T', document: {} })))
    const out = await fetchShare('http://x/', 'sb_publishable_k', 'AbCdEf123456', fetchImpl)
    expect(out.signed_paths).toEqual({})
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://x/functions/v1/share?slug=AbCdEf123456')
    expect(init.headers).toEqual({ apikey: 'sb_publishable_k' })
    expect(init.credentials).toBe('omit')
  })

  it('maps a 404 to the switched-off message and other failures to a generic one', async () => {
    const f404 = vi.fn(async () => new Response('{}', { status: 404 }))
    await expect(fetchShare('http://x', 'k', 'AbCdEf123456', f404)).rejects.toThrow(MESSAGES.gone)
    const f500 = vi.fn(async () => new Response('{}', { status: 500 }))
    await expect(fetchShare('http://x', 'k', 'AbCdEf123456', f500)).rejects.toThrow(
      'The project could not be loaded (500).',
    )
  })
})
