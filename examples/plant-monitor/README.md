# Plant monitor sample server

Goes with the **Plant monitor (real API)** template in Cirku's New project dialog (Phase 8, real-internet bridge).

1. Install [Node.js](https://nodejs.org) 18 or newer, then run `node plant-server.mjs` in this folder. It listens on `http://localhost:3000` (your PC only).
2. In Cirku, create a project from **Plant monitor (real API)**.
3. Network panel: turn on **Send to the real internet**. `localhost:3000` is already set to Real.
4. Run. Cirku asks once whether the ESP32 may reach `localhost:3000`: pick **Always for this project**.
5. Open `http://localhost:3000`. Readings arrive every 2 seconds. The soil dries a little every few seconds (a day lasts 10 minutes). Press **Water now**: the pump turns on, the soil goes back up.

Every call shows in the packet inspector with a **REAL** badge.

## Your own API

The sketch posts `{"id","soil","temperature","humidity","pump"}` as JSON to `API_URL + "/api/readings"` and reads `"pump":"on"`, `"off"` or `"auto"` from the answer. Point `API_URL` at your own server (http or https) and answer the same way.

To keep an API key out of the project file, add it under **Secrets** in the Network panel (e.g. `PLANT_API_KEY`) and write `{{PLANT_API_KEY}}` in the sketch, e.g. `http.addHeader("Authorization", "Bearer {{PLANT_API_KEY}}")`. Cirku fills in the real value from your OS keychain just before the call leaves your PC.

## MQTT

Set `MQTT_HOST` in the sketch (e.g. `broker.hivemq.com`) and the board also publishes `cirku/plant/plant-1/soil` and `.../temperature`, and listens on `cirku/plant/plant-1/pump` for `on`, `off` or `auto`. Public brokers are open to everyone: don't send anything private there.
