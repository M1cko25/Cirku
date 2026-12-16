import { describe, expect, it, vi } from 'vitest'
import { deepLink, detectOs, fetchShareInfo, slugFromLocation, thumbnailUrl } from './share'

describe('share landing page', () => {
  it('reads the slug from /p/<slug> or ?s=', () => {
    expect(slugFromLocation('/p/AbCdEf123456', '')).toBe('AbCdEf123456')
    expect(slugFromLocation('/p/AbCdEf123456/', '')).toBe('AbCdEf123456')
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

  it('detects the OS for the download buttons', () => {
    expect(detectOs('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('windows')
    expect(detectOs('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('macos')
    expect(detectOs('Mozilla/5.0 (X11; Linux x86_64)')).toBe('linux')
    expect(detectOs('Mozilla/5.0 (Linux; Android 14)')).toBeNull()
  })

  it('calls get_share_info with the publishable key', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ title: 'Room' })))
    const info = await fetchShareInfo('http://x', 'pk', 'AbCdEf123456', fetchImpl)
    expect(info?.title).toBe('Room')
    expect(fetchImpl).toHaveBeenCalledWith('http://x/rest/v1/rpc/get_share_info', {
      method: 'POST',
      headers: { apikey: 'pk', 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_slug: 'AbCdEf123456' }),
    })
  })
})
