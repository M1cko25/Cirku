---
tags: [design, ui, phase-8]
status: approved by Mico 2026-12-20
updated: 2026-12-20
---
# Real Network UI v1 (Phase 8 steps 8.1–8.7)

Written UI description per [[Decisions]] ADR-015, for the real-internet IoT bridge (ADR-077, [[Implementation Phases]] 8.1–8.7). No Figma calls.

## A. "Real network" section in the Network panel (8.1, 8.3)
- New section at the top of the Network panel, above Routers: **Real network** with one switch, **Send to the real internet**, off by default. Off = everything goes to the Cirku broker and HTTP mock, as today.
- When on, a small table **Where calls go** appears:
  - One row per host the project has used or the user added: host name (e.g. `myapp.com`, `broker.hivemq.com`, `localhost:3000`), the kind (HTTP, HTTPS, MQTT) and a **Real / Mock** dropdown.
  - Last row, always there: **Everything else: Real / Mock** (default Real).
  - **+ Add host** adds a row by hand. Hosts the firmware calls show up by themselves the first time they are used.
  - `localhost`, `127.0.0.1` and LAN addresses (192.168.x.x, 10.x.x.x) are allowed and reach the user's own PC or network, so a dev server on `http://localhost:3000` gets live readings. A grey hint under the table says so.
  - The Cirku names (`broker.cirku.local`, `api.cirku.local`) always stay on the built-in broker and mock.
- **Secrets** (8.6), under the table: rows of name + hidden value (eye button to show), **+ Add secret**. Values live in the OS keychain, never in the `.cirku` file. In code you write `{{PLANT_API_KEY}}` inside a URL, header, body, or MQTT username/password, and the bridge puts the real value in just before the call leaves the PC. A shared project carries only the names, so a friend who opens it is asked to fill in their own values.

## B. Status bar chip while running (8.1)
- When the switch is on, the status bar shows an amber globe chip **Real network** with the count of real calls so far (e.g. "Real network · 12"). Click opens the Network panel. When off, no chip.

## C. First-time prompt (8.6)
- The first time a board calls a host that is set to Real and not yet allowed, a dialog opens (the simulation keeps running; the firmware just sees a slow network):
  - Title: **"plant (ESP32) wants to reach the internet"**
  - List of the waiting hosts with their kind, e.g. `myapp.com` (HTTPS), `broker.hivemq.com:1883` (MQTT).
  - Buttons: **Block**, **Allow once**, **Always for this project** (default button).
  - Allow once lasts until Stop. Block: the firmware gets "connection refused". If nobody answers before the firmware's own timeout, the firmware gets a timeout.
- **Shared and template projects**: opening a project made by someone else, or created from a template, turns the switch off and shows a one-line banner in the Network panel: "This project came from someone else. Real network stays off until you turn it on." Its saved "Always" answers are cleared, so nothing is sent until you allow it yourself.
- **Rate limit**: each board may send at most 10 real requests or publishes per second (fixed in v1, no setting). Extra calls fail fast with "rate limited" in the packet inspector and the firmware gets an error, so a runaway `loop()` cannot flood someone's API.

## D. Packet inspector (8.5)
- Each HTTP and MQTT row gets a small badge: amber **REAL** or grey **MOCK**.
- New filter button **Real only** next to the packet type buttons.
- Details pane of a real call: method, full URL, status, request and response headers and body (first 64 kB), and the total time in ms (the bridge measures request to response; no DNS/TLS split in v1). A secret's value is shown as `{{PLANT_API_KEY}}`, never the real value.
- Failed calls show the reason the firmware sees: "DNS: host not found", "timeout after 5000 ms", "TLS: certificate not trusted", "connection refused", "blocked by you", "rate limited".
- **Copy as cURL** button in the details pane (secrets stay as `{{NAME}}`).

## E. Sensor value controls (8.4)
- While running, every sensor's inspector already has a live value; it gets a **slider** (e.g. soil moisture 0–100 %, temperature −10–50 °C) that sets the value right away. Dragging it pauses that sensor's curve.
- Below it, a **Curve** box, saved in the project:
  - Preset dropdown: **None**, **Day/night** (min, max), **Drying soil** (start, dry rate per hour, jumps back to start when the pump or a "watered" event runs), **Random noise** (± amount), **Steps** (a list of time → value).
  - **Curve speed**: "1 day lasts" 24 h / 1 h / 10 min / 1 min. This only speeds up the curve, not the simulation, so a day of readings reaches your API in minutes while the firmware still runs in real time.
  - A small line preview of the next day of values, with a dot for "now".

## F. Plant monitor template (8.7)
- New card in the New project dialog: **Plant monitor (real API)**: ESP32, soil moisture sensor with a Drying soil curve, DHT22, relay + mini pump.
- The project opens with Real network **off** (as all templates) and the lesson side panel explains: set `API_URL` at the top of the sketch (default `http://localhost:3000`), run the sample server from the docs (`node plant-server.mjs`, a tiny Node server with a web page showing the readings and a **Water now** button), turn the switch on.
- The sketch also publishes to `cirku/plant/<id>/...` on a public MQTT broker if `MQTT_HOST` is set, and listens for `pump/on`.

## G. Not in v1
- Client certificates for MQTT (AWS IoT style). Username/password and TLS are in.
- Incoming webhooks to the board (the user's server calling the board). The board polls or subscribes instead.
- Raw `WiFiClient` / Python socket to arbitrary real hosts: comes after HTTP and MQTT work.
- A setting for the rate limit.
