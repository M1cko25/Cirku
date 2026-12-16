// Manual check of the 4.2 magic link flow on the LOCAL stack (Mailpit):
// signInWithOtp (PKCE, redirect cirku://auth-callback) -> read the mail -> follow the link ->
// expect a redirect to cirku://auth-callback?code=... -> exchangeCodeForSession.
// Run: node supabase/tests/magic-link-check.mjs   (needs `npx supabase start`)
import { execSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  execSync('npx supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split(/\r?\n/)
    .filter((l) => l.includes('='))
    .map((l) => {
      const i = l.indexOf('=')
      return [l.slice(0, i), l.slice(i + 1).replace(/^"|"$/g, '')]
    }),
)
const store = new Map()
const storage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => void store.set(k, v),
  removeItem: (k) => void store.delete(k),
}
const client = createClient(env.API_URL, env.PUBLISHABLE_KEY, {
  auth: { flowType: 'pkce', storage, persistSession: true, detectSessionInUrl: false },
})
const email = `magic-${Date.now()}@example.com`
const { error } = await client.auth.signInWithOtp({
  email,
  options: { emailRedirectTo: 'cirku://auth-callback', shouldCreateUser: true },
})
if (error) throw error

let link = null
for (let i = 0; i < 20 && !link; i++) {
  await new Promise((r) => setTimeout(r, 500))
  const list = await (await fetch(`${env.MAILPIT_URL}/api/v1/search?query=to:${encodeURIComponent(email)}`)).json()
  const msg = list.messages?.[0]
  if (!msg) continue
  const full = await (await fetch(`${env.MAILPIT_URL}/api/v1/message/${msg.ID}`)).json()
  link = (full.Text.match(/https?:\/\/\S+verify\S+/) ?? [])[0]?.replace(/[)\]]$/, '') ?? null
}
if (!link) throw new Error('No magic link mail found')
const res = await fetch(link, { redirect: 'manual' })
const location = res.headers.get('location') ?? ''
console.log('redirect scheme:', location.split('?')[0])
const code = new URL(location.replace('cirku://', 'http://x/')).searchParams.get('code')
if (!code) throw new Error(`No code in redirect: ${location.split('?')[0]}`)
const { data, error: exErr } = await client.auth.exchangeCodeForSession(code)
if (exErr) throw exErr
const { data: profile } = await client.from('profiles').select('display_name, plan').single()
console.log('signed in:', data.user.email === email, 'profile:', JSON.stringify(profile))
