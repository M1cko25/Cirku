import { expect, it } from 'vitest'
import { readSupabaseEnv } from './index'

it('returns null until both settings are present', () => {
  expect(readSupabaseEnv({})).toBeNull()
  expect(
    readSupabaseEnv({
      VITE_SUPABASE_URL: 'http://127.0.0.1:54321',
      VITE_SUPABASE_ANON_KEY: 'anon',
    }),
  ).toEqual({ url: 'http://127.0.0.1:54321', anonKey: 'anon' })
})
