#!/usr/bin/env node
// Sample server for Cirku's "Plant monitor (real API)" template (Phase 8, step 8.7).
// No dependencies: `node plant-server.mjs`, then open http://localhost:3000.
//   POST /api/readings  the simulated ESP32 sends {"id","soil","temperature","humidity","pump"};
//                       the answer {"pump":"on"|"off"|"auto"} is the command for the pump.
//   POST /api/pump      the web page's buttons: {"pump":"on"|"off"|"auto"}.
//   GET  /api/state     latest reading, command and history, for the page.
// Env: PORT (default 3000). Binds to localhost only.
// SPDX-License-Identifier: GPL-3.0-only
import { createServer } from 'node:http'

const PORT = Number(process.env.PORT ?? 3000)
const WATER_MS = 8000
let latest = null
let command = 'auto'
let waterUntil = 0
const history = []

function currentCommand() {
  if (command === 'water' && Date.now() > waterUntil) command = 'auto'
  return command === 'water' ? 'on' : command
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (c) => {
      body += c
      if (body.length > 64 * 1024) reject(new Error('too large'))
    })
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {})
      } catch (err) {
        reject(err)
      }
    })
  })
}

function send(res, status, data, type = 'application/json') {
  const body = type === 'application/json' ? JSON.stringify(data) : data
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
  res.end(body)
}

const PAGE = `<!doctype html><meta charset="utf-8"><title>My plant</title>
<style>body{font:16px system-ui;margin:2rem;max-width:40rem}b{font-size:2rem}button{font:inherit;padding:.5rem 1rem;margin-right:.5rem}
.row{display:flex;gap:2rem;margin:1rem 0}svg{border:1px solid #ccc;width:100%;height:120px}</style>
<h1>My plant</h1><p id="seen">Waiting for the simulated ESP32...</p>
<div class="row"><div>Soil<br><b id="soil">-</b> %</div><div>Temperature<br><b id="temp">-</b> &deg;C</div>
<div>Humidity<br><b id="hum">-</b> %</div><div>Pump<br><b id="pump">-</b></div></div>
<p><button id="water">Water now</button><button data-c="auto">Auto</button><button data-c="off">Pump off</button> Command: <span id="cmd"></span></p>
<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline id="line" fill="none" stroke="#2a7" stroke-width="1.5"/></svg>
<script>
const $ = (id) => document.getElementById(id)
const post = (c) => fetch('/api/pump', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pump: c }) })
$('water').onclick = () => post('water')
for (const b of document.querySelectorAll('[data-c]')) b.onclick = () => post(b.dataset.c)
async function tick() {
  const s = await (await fetch('/api/state')).json()
  $('cmd').textContent = s.command
  if (s.latest) {
    $('seen').textContent = 'Last reading ' + new Date(s.latest.at).toLocaleTimeString()
    $('soil').textContent = s.latest.soil
    $('temp').textContent = s.latest.temperature ?? '-'
    $('hum').textContent = s.latest.humidity ?? '-'
    $('pump').textContent = s.latest.pump ? 'ON' : 'off'
  }
  const pts = s.history.map((h, i) => (i * 100) / Math.max(1, s.history.length - 1) + ',' + (100 - h.soil)).join(' ')
  $('line').setAttribute('points', pts)
}
setInterval(tick, 1000); tick()
</script>`

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://localhost:${PORT}`)
    if (req.method === 'GET' && url.pathname === '/') return send(res, 200, PAGE, 'text/html')
    if (req.method === 'GET' && url.pathname === '/api/state') {
      return send(res, 200, { latest, command: currentCommand(), history })
    }
    if (req.method === 'POST' && url.pathname === '/api/readings') {
      const r = await readJson(req)
      if (typeof r.soil !== 'number') return send(res, 400, { error: 'soil must be a number' })
      latest = { ...r, at: Date.now() }
      history.push({ soil: r.soil, at: latest.at })
      if (history.length > 200) history.shift()
      console.log(`reading: soil ${r.soil}%  temp ${r.temperature}  pump ${r.pump ? 'on' : 'off'}`)
      return send(res, 200, { pump: currentCommand() })
    }
    if (req.method === 'POST' && url.pathname === '/api/pump') {
      const { pump } = await readJson(req)
      if (!['on', 'off', 'auto', 'water'].includes(pump))
        return send(res, 400, { error: 'bad pump' })
      command = pump
      if (pump === 'water') waterUntil = Date.now() + WATER_MS
      console.log(`command: ${pump}`)
      return send(res, 200, { pump: currentCommand() })
    }
    send(res, 404, { error: 'not found' })
  } catch (err) {
    send(res, 400, { error: String(err) })
  }
})

export function start(port = PORT) {
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)))
}

if (
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith('plant-server.mjs')
) {
  start().then(() => console.log(`Plant server on http://localhost:${PORT}`))
}
