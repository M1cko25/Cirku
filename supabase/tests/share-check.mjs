// Manual check of 4.4/4.5 on the LOCAL stack: sync a project with a model, share it, open it signed out.
import { createClient } from '@supabase/supabase-js'
import { localEnv } from './localEnv.mjs'

const env = localEnv()
const owner = createClient(env.API_URL, env.PUBLISHABLE_KEY, { auth: { persistSession: false } })
const email = `share-${Date.now()}@example.com`
const { data: signUp, error: e1 } = await owner.auth.signUp({ email, password: 'pass-1234-word' })
if (e1) throw e1
const uid = signUp.user.id
const glb = new Uint8Array([103, 108, 84, 70, 2, 0, 0, 0])
const path = `${uid}/check.glb`
const up = await owner.storage.from('models').upload(path, glb, { contentType: 'application/octet-stream' })
if (up.error) throw up.error
const doc = { id: crypto.randomUUID(), name: 'Shared room', scene: { models: [{ glbBase64: `cirku-asset:models/${path}` }] } }
const { data: saved, error: e2 } = await owner.rpc('save_project_version', {
  p_local_id: doc.id, p_title: doc.name, p_document: doc, p_device_name: 'CHECK-PC',
})
if (e2) throw e2
console.log('sync:', saved.status)
const { data: link, error: e3 } = await owner.functions.invoke('share', { method: 'POST', body: { projectId: saved.project_id } })
if (e3) throw new Error(`share POST: ${e3.message} ${await e3.context?.text?.()}`)
console.log('share link slug length:', link.slug.length, 'enabled:', link.enabled)

const anon = createClient(env.API_URL, env.PUBLISHABLE_KEY, { auth: { persistSession: false } })
const { data: info } = await anon.rpc('get_share_info', { p_slug: link.slug })
console.log('anon info:', info.title, '/', info.owner_name)
const { data: opened, error: e4 } = await anon.functions.invoke(`share?slug=${link.slug}`, { method: 'GET' })
if (e4) throw new Error(`share GET: ${e4.message} ${await e4.context?.text?.()}`)
const signedPath = Object.values(opened.signed_paths)[0]
const bytes = new Uint8Array(await (await fetch(`${env.API_URL}${signedPath}`)).arrayBuffer())
console.log('anon document title:', opened.document.name, 'model bytes via signed URL:', bytes.length === glb.length)
const { data: direct } = await anon.storage.from('models').download(path)
console.log('anon direct download blocked:', direct === null)

await owner.from('share_links').update({ revoked_at: new Date().toISOString() }).eq('slug', link.slug)
const off = await anon.functions.invoke(`share?slug=${link.slug}`, { method: 'GET' })
console.log('after switching off:', off.error ? (await off.error.context.json()).error.message : 'STILL OPEN')
const again = await owner.functions.invoke('share', { method: 'POST', body: { projectId: saved.project_id } })
console.log('switch on again, same slug:', again.data.slug === link.slug, again.data.enabled)
