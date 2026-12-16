// Reads the LOCAL stack settings from `npx supabase status -o env` (never printed).
import { execSync } from 'node:child_process'

export function localEnv() {
  const text = execSync('npx supabase status -o env', {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  })
  const env = Object.fromEntries(
    text
      .split(/\r?\n/)
      .filter((l) => l.includes('='))
      .map((l) => {
        const i = l.indexOf('=')
        return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]
      }),
  )
  if (!env.API_URL?.startsWith('http://127.0.0.1')) throw new Error('Not the local stack')
  return env
}
