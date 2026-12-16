#!/usr/bin/env node
// Tiny CDP helper for checking the running app (step 4.x checks). Never touches mouse or keyboard.
//   node tools/cloud/cdp.mjs eval "<js returning a value>"      (pinia stores via store('id'))
//   node tools/cloud/cdp.mjs shot <out.png>
// Start the app with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333.
import { writeFileSync } from 'node:fs'

const PORT = Number(process.env.CDP_PORT ?? 9333)
const PRELUDE = `
  const store = (id) => document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get(id)
  const platform = () => { const pr = document.querySelector('#app').__vue_app__._context.provides; for (const k of Reflect.ownKeys(pr)) if (pr[k] && pr[k].secureStoreGet) return pr[k] }
  const setInput = (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })) }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const q = (sel) => document.querySelector(sel)
  const byText = (sel, text) => [...document.querySelectorAll(sel)].find((e) => e.textContent.trim().includes(text))
  const tauriEmit = (event, payload) => window.__TAURI_INTERNALS__.invoke('plugin:event|emit', { event, payload })
`

async function connect() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  const page = targets.find((t) => t.type === 'page' && !t.url.startsWith('devtools'))
  if (!page) throw new Error('No page target')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true })
    ws.addEventListener('error', rej, { once: true })
  })
  let id = 1
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(String(ev.data))
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const n = id++
      pending.set(n, resolve)
      ws.send(JSON.stringify({ id: n, method, params }))
    })
  return { ws, send }
}

const [cmd, arg] = process.argv.slice(2)
const { ws, send } = await connect()
if (cmd === 'eval') {
  const res = await send('Runtime.evaluate', {
    expression: `(async () => { ${PRELUDE}; ${arg} })()`,
    awaitPromise: true,
    returnByValue: true,
  })
  if (res.result?.exceptionDetails) {
    console.error(JSON.stringify(res.result.exceptionDetails).slice(0, 800))
    process.exitCode = 1
  } else {
    console.log(JSON.stringify(res.result?.result?.value, null, 1))
  }
} else if (cmd === 'shot') {
  const res = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(arg, Buffer.from(res.result.data, 'base64'))
  console.log('saved', arg)
}
ws.close()
