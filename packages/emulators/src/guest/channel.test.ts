import { describe, expect, it } from 'vitest'
import { GuestChannelClient, GuestChannelHost, createGuestChannelBuffer } from './channel'

describe('GuestChannelHost.waitRequestAsync', () => {
  it('resolves once the guest posts its first request, without blocking the thread', async () => {
    const sab = createGuestChannelBuffer(4096)
    const host = new GuestChannelHost(sab)
    setTimeout(() => new GuestChannelClient(sab).post({ op: 'hello' }), 20)
    await expect(host.waitRequestAsync(2000)).resolves.toBe(true)
    expect(host.waitRequest(0)).toEqual({ op: 'hello' })
  })

  it('resolves false when the guest never asks', async () => {
    const host = new GuestChannelHost(createGuestChannelBuffer(4096))
    await expect(host.waitRequestAsync(30)).resolves.toBe(false)
  })
})
