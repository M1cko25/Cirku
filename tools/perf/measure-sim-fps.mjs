#!/usr/bin/env node
// Measure render fps and simulation speed of the running release app over CDP (step 4.0a).
// Does not touch the mouse, keyboard or the window: start the app hidden with remote debugging:
//
//   set WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9333 --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling
//   apps\desktop\src-tauri\target\release\cirku.exe <path>\world-fifty-parts.cirku
//   node tools/perf/measure-sim-fps.mjs [--port 9333] [--settle 4] [--seconds 8] [--screenshot out.png]  (one picture per view, on High)
//
// Start the app fresh for each project: the first view is the camera saved in the project, and only
// opening the project sets it. For each view (saved camera, close-up, top view) and each graphics
// level it samples the status-bar fps every 500 ms, first with the simulation stopped, then running.
// Prints a Markdown table, and how many fires still burned at the end of each view.

import { writeFileSync } from 'node:fs'

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
const PORT = Number(opt('port', '9333'))
const SETTLE_S = Number(opt('settle', '4'))
const SECONDS = Number(opt('seconds', '8'))
const SCREENSHOT = opt('screenshot', null)
const LEVELS = ['high', 'medium', 'low']
const VIEWS = [
  { id: 'saved', label: 'Camera saved in the project', js: '' },
  { id: 'home', label: 'Default camera (close, parts + trio)', js: 'editor.requestCameraHome()' },
  { id: 'top', label: 'Top view (room, person, parts)', js: "editor.requestCameraPreset('top')" },
]

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function connect() {
  const targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()
  const page = targets.find((t) => t.type === 'page')
  if (!page) throw new Error('No page target; is the app running with remote debugging?')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  let nextId = 1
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
      const id = nextId++
      pending.set(id, resolve)
      ws.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', {
      expression: `(async () => { ${PRELUDE}; ${expression} })()`,
      awaitPromise: true,
      returnByValue: true,
    })
    if (res.result?.exceptionDetails) {
      throw new Error(JSON.stringify(res.result.exceptionDetails).slice(0, 400))
    }
    return res.result?.result?.value
  }
  return { ws, send, evaluate }
}

const PRELUDE = `
  const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia
  const store = (id) => pinia._s.get(id)
  const editor = store('editor')
  const sim = store('simulation')
  const graphics = store('graphics')
  const click = (label) => document.querySelector('[aria-label="' + label + '"]')?.click()
`

function stats(values) {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted[Math.floor(sorted.length / 2)]
  return { median: mid, min: sorted[0], max: sorted[sorted.length - 1] }
}

const fmt = (s, digits = 0) =>
  s ? `${s.median.toFixed(digits)} (${s.min.toFixed(digits)}–${s.max.toFixed(digits)})` : '—'

async function sample(cdp, withRatio) {
  const fps = []
  const ratio = []
  const end = Date.now() + SECONDS * 1000
  while (Date.now() < end) {
    const v = await cdp.evaluate('return [editor.fps, sim.realTimeRatio, sim.status]')
    fps.push(v[0])
    if (withRatio && v[2] === 'running' && v[1] > 0) ratio.push(v[1])
    await sleep(500)
  }
  return { fps: stats(fps), ratio: stats(ratio) }
}

async function main() {
  const cdp = await connect()
  const before = await cdp.evaluate('return graphics.setting')
  const rows = []
  const info = await cdp.evaluate(
    'return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, parts: store("project").project.parts.length }',
  )
  console.error(`window ${info.w}x${info.h} @${info.dpr}, ${info.parts} parts`)

  for (const view of VIEWS) {
    await cdp.evaluate("if (sim.status !== 'idle') sim.stop()")
    await cdp.evaluate(view.js)
    for (const running of [false, true]) {
      if (running) {
        await cdp.evaluate("click('Run simulation')")
        for (let i = 0; i < 120; i++) {
          if ((await cdp.evaluate('return sim.status')) === 'running') break
          await sleep(500)
        }
        await sleep(2000)
      }
      for (const level of LEVELS) {
        await cdp.evaluate(`graphics.setSetting('${level}')`)
        await sleep(SETTLE_S * 1000)
        const s = await sample(cdp, running)
        rows.push({ view: view.label, running, level, ...s })
        console.error(
          `${view.id} ${running ? 'running' : 'idle'} ${level}: fps ${fmt(s.fps)} ratio ${fmt(s.ratio, 2)}`,
        )
        if (SCREENSHOT && running && level === 'high') {
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
          const file = SCREENSHOT.replace(/(\.png)?$/, `-${view.id}.png`)
          writeFileSync(file, Buffer.from(shot.result.data, 'base64'))
        }
      }
    }
    const fires = await cdp.evaluate('return Object.values(sim.fireState?.items ?? {})')
    if (fires.length > 0) {
      console.error(`${view.id}: ${fires.filter((f) => f.burning).length} of ${fires.length} burning`)
    }
  }
  const serial = await cdp.evaluate(
    'const l = Object.values(sim.serialLinesByBoardId)[0] ?? []; return l.slice(-4).map((x) => x.text)',
  )
  await cdp.evaluate(
    `click('Stop simulation'); graphics.setSetting('${before}'); editor.requestCameraHome()`,
  )
  cdp.ws.close()

  console.log('| View | Simulation | High | Medium | Low | Sim speed (High) |')
  console.log('|---|---|---|---|---|---|')
  for (const view of VIEWS) {
    for (const running of [false, true]) {
      const r = (level) =>
        rows.find((x) => x.view === view.label && x.running === running && x.level === level)
      const cells = LEVELS.map((l) => fmt(r(l)?.fps))
      const ratio = running ? `${fmt(r('high')?.ratio, 2)}×` : '—'
      console.log(`| ${view.label} | ${running ? 'running' : 'idle'} | ${cells.join(' | ')} | ${ratio} |`)
    }
  }
  console.log(`\nLast serial lines: ${JSON.stringify(serial)}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
