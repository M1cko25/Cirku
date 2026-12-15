import { expect, it } from 'vitest'
import { readSupabaseEnv } from './index'

const url = 'https://example.supabase.co'

it('returns null until both settings are present', () => {
  expect(readSupabaseEnv({})).toBeNull()
  expect(readSupabaseEnv({ VITE_SUPABASE_URL: url })).toBeNull()
})

it('accepts the publishable key, or the legacy anon key', () => {
  expect(
    readSupabaseEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' }),
  ).toEqual({ url, publishableKey: 'sb_publishable_x' })
  expect(readSupabaseEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: 'anon' })).toEqual({
    url,
    publishableKey: 'anon',
  })
})

it('refuses a secret key', () => {
  expect(() =>
    readSupabaseEnv({ VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_secret_x' }),
  ).toThrow()
})
