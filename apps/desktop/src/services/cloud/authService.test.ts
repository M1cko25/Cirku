import { describe, expect, it, vi } from 'vitest'
import { createMockPlatform } from '@cirku/ui'
import type { CirkuSupabase } from '@cirku/supabase-client'
import {
  AUTH_CALLBACK_URL,
  friendlyAuthError,
  isValidEmail,
  parseDeepLink,
  sendMagicLink,
  startOAuthSignIn,
} from './authService'
import { createSecureAuthStorage } from './supabaseService'

describe('parseDeepLink', () => {
  it('reads the PKCE code from the auth callback', () => {
    expect(parseDeepLink('cirku://auth-callback?code=abc-123')).toEqual({
      kind: 'auth-callback',
      code: 'abc-123',
      error: null,
    })
  })

  it('reads errors from the query or fragment', () => {
    expect(
      parseDeepLink('cirku://auth-callback#error=access_denied&error_description=Link+expired'),
    ).toEqual({ kind: 'auth-callback', code: null, error: 'Link expired' })
  })

  it('reads share slugs and rejects bad ones', () => {
    expect(parseDeepLink('cirku://open/AbCdEf123456')).toEqual({
      kind: 'open',
      slug: 'AbCdEf123456',
    })
    expect(parseDeepLink('cirku://open/AbCdEf123456/')).toEqual({
      kind: 'open',
      slug: 'AbCdEf123456',
    })
    expect(parseDeepLink('cirku://open/../etc')).toBeNull()
    expect(parseDeepLink('https://example.com')).toBeNull()
  })

  it('reads marketplace item links and rejects bad ones', () => {
    const id = '1bfbcace-93b5-4d9c-acfc-a0d922f4adc3'
    expect(parseDeepLink(`cirku://market/${id}`)).toEqual({ kind: 'market', id })
    expect(parseDeepLink('cirku://market/1234')).toBeNull()
    expect(parseDeepLink('cirku://market/../open/AbCdEf123456')).toBeNull()
  })
})

describe('sign-in calls', () => {
  it('sends the magic link back to the app', async () => {
    const signInWithOtp = vi.fn().mockResolvedValue({ error: null })
    const client = { auth: { signInWithOtp } } as unknown as CirkuSupabase
    await sendMagicLink(client, ' me@example.com ')
    expect(signInWithOtp).toHaveBeenCalledWith({
      email: 'me@example.com',
      options: { emailRedirectTo: AUTH_CALLBACK_URL, shouldCreateUser: true },
    })
  })

  it('opens OAuth in the system browser', async () => {
    const signInWithOAuth = vi
      .fn()
      .mockResolvedValue({ data: { url: 'https://auth.example/authorize' }, error: null })
    const client = { auth: { signInWithOAuth } } as unknown as CirkuSupabase
    const openExternalUrl = vi.fn().mockResolvedValue(undefined)
    await startOAuthSignIn(client, createMockPlatform({ openExternalUrl }), 'github')
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'github',
      options: { redirectTo: AUTH_CALLBACK_URL, skipBrowserRedirect: true },
    })
    expect(openExternalUrl).toHaveBeenCalledWith('https://auth.example/authorize')
  })
})

describe('secure auth storage', () => {
  it('keeps the session in the keychain', async () => {
    const platform = createMockPlatform()
    const storage = createSecureAuthStorage(platform)
    await storage.setItem('cirku-auth', '{"a":1}')
    expect(await platform.secureStoreGet('cirku-auth')).toBe('{"a":1}')
    expect(await storage.getItem('cirku-auth')).toBe('{"a":1}')
    await storage.removeItem('cirku-auth')
    expect(await platform.secureStoreGet('cirku-auth')).toBeNull()
  })

  it('falls back to memory (never a file) when the keychain fails', async () => {
    const fail = () => Promise.reject(new Error('no keychain'))
    const platform = createMockPlatform({
      secureStoreGet: fail,
      secureStoreSet: fail,
      secureStoreDelete: fail,
    })
    const storage = createSecureAuthStorage(platform)
    await storage.setItem('cirku-auth', 'x')
    expect(await storage.getItem('cirku-auth')).toBe('x')
  })
})

it('validates email and explains common errors', () => {
  expect(isValidEmail('a@b.co')).toBe(true)
  expect(isValidEmail('nope')).toBe(false)
  expect(friendlyAuthError('Email rate limit exceeded')).toMatch(/Too many/)
})
