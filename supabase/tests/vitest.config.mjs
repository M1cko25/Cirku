import { defineConfig } from 'vitest/config'

// RLS tests against the LOCAL Supabase stack (step 4.8). Not part of `npm test`:
// run `npx supabase start`, then `npm run test:rls`.
export default defineConfig({
  test: {
    name: 'rls',
    root: import.meta.dirname,
    include: ['**/*.test.mjs'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
})
