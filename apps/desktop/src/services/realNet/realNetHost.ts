import type { RealHttpResult, RealMqttEvents } from '@cirku/emulators'
import { parseHttpUrl } from '@cirku/sim-core'
import type { RealNetHostApi } from '@/sim/realNetBridge'

/**
 * Main-thread side of the real-internet bridge (Phase 8, ADR-077): checks the safety gate (8.6),
 * then calls the Rust bridge (`commands/realnet.rs`). Secrets are filled in by Rust, so the
 * `{{NAME}}` placeholders in a request never become real values here.
 */

export const REALNET_MQTT_EVENT = 'cirku://realnet-mqtt'

export type RealNetCallKind = 'HTTP' | 'HTTPS' | 'MQTT' | 'MQTTS'

/** Answer to the first-time prompt (8.6). */
export type RealNetAnswer = 'block' | 'once' | 'always'

export interface RealNetPermissionRequest {
  readonly stationId: string
  /** `myapp.com`, `localhost:3000`, `broker.hivemq.com:8883`. */
  readonly host: string
  readonly kind: RealNetCallKind
}

/**
 * Who may be reached (8.6). Hosts marked "Always" in the project pass; others wait for `prompt`
 * (the dialog). Without a prompt nothing unknown is sent. "Once" and "Block" last until Stop.
 */
export class RealNetPermissions {
  readonly #always = new Set<string>()
  readonly #once = new Set<string>()
  readonly #blocked = new Set<string>()
  readonly #pending = new Map<string, Promise<boolean>>()
  #prompt: ((req: RealNetPermissionRequest) => Promise<RealNetAnswer>) | null
  /** Called when the user picks "Always", so the project can save it. */
  readonly #onAlways: (host: string) => void

  constructor(
    options: {
      allowedHosts?: readonly string[]
      prompt?: (req: RealNetPermissionRequest) => Promise<RealNetAnswer>
      onAlways?: (host: string) => void
    } = {},
  ) {
    for (const h of options.allowedHosts ?? []) this.#always.add(h.toLowerCase())
    this.#prompt = options.prompt ?? null
    this.#onAlways = options.onAlways ?? (() => {})
  }

  setPrompt(prompt: ((req: RealNetPermissionRequest) => Promise<RealNetAnswer>) | null): void {
    this.#prompt = prompt
  }

  /** `host` with and without its port both count, so "Always" on `myapp.com` covers `:443`. */
  isAllowed(host: string): boolean {
    const h = host.toLowerCase()
    const bare = h.replace(/:\d+$/, '')
    return this.#always.has(h) || this.#always.has(bare) || this.#once.has(h)
  }

  async check(req: RealNetPermissionRequest): Promise<boolean> {
    const key = req.host.toLowerCase()
    if (this.isAllowed(key)) return true
    if (this.#blocked.has(key) || !this.#prompt) return false
    // Several boards asking for the same host share one prompt.
    let pending = this.#pending.get(key)
    if (!pending) {
      const prompt = this.#prompt
      pending = prompt(req)
        .catch((): RealNetAnswer => 'block')
        .then((answer) => {
          this.#pending.delete(key)
          if (answer === 'always') {
            this.#always.add(key)
            this.#onAlways(req.host)
          } else if (answer === 'once') this.#once.add(key)
          else this.#blocked.add(key)
          return answer !== 'block'
        })
      this.#pending.set(key, pending)
    }
    return pending
  }
}

export interface RealNetHostDeps {
  readonly invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>
  readonly listen: (
    event: string,
    handler: (event: { payload: unknown }) => void,
  ) => Promise<() => void>
  /** Project whose keychain secrets fill `{{NAME}}`. */
  readonly projectId: string
  readonly permissions: RealNetPermissions
}

interface MqttEventPayload {
  readonly sessionId: number
  readonly kind: 'connect' | 'connectFailed' | 'message' | 'closed'
  readonly data: Record<string, unknown> | null
}

/** Rust MQTT session ids are unique for the app's lifetime, across simulation runs. */
let nextRustSessionId = 1

function hostOfUrl(url: string): { host: string; kind: RealNetCallKind } | null {
  const t = parseHttpUrl(url)
  if (!t) return null
  const defaultPort = t.secure ? 443 : 80
  return {
    host: t.port === defaultPort ? t.host : `${t.host}:${t.port}`,
    kind: t.secure ? 'HTTPS' : 'HTTP',
  }
}

export function createRealNetHost(deps: RealNetHostDeps): RealNetHostApi & { dispose(): void } {
  const sessions = new Map<number, { rustId: number; events: RealMqttEvents }>()
  const byRustId = new Map<number, RealMqttEvents>()
  let unlisten: (() => void) | null = null
  let disposed = false

  const listening = deps
    .listen(REALNET_MQTT_EVENT, ({ payload }) => {
      const p = payload as MqttEventPayload
      const events = byRustId.get(p.sessionId)
      if (!events) return
      const d = p.data ?? {}
      const ignore = (r: unknown) => void Promise.resolve(r).catch(() => {})
      if (p.kind === 'connect') ignore(events.onConnect())
      else if (p.kind === 'connectFailed') {
        byRustId.delete(p.sessionId)
        ignore(events.onConnectFailed(Number(d.rc ?? -1), String(d.reason ?? 'failed')))
      } else if (p.kind === 'message') {
        ignore(
          events.onMessage(
            String(d.topic ?? ''),
            Array.isArray(d.payload) ? (d.payload as number[]) : [],
            Number(d.qos ?? 0),
            d.retain === true,
          ),
        )
      } else if (p.kind === 'closed') {
        byRustId.delete(p.sessionId)
        ignore(events.onClosed(String(d.reason ?? 'closed')))
      }
    })
    .then((fn) => {
      if (disposed) fn()
      else unlisten = fn
    })

  const rust = (id: number) => sessions.get(id)?.rustId

  return {
    async http(stationId, req): Promise<RealHttpResult> {
      const target = hostOfUrl(req.url)
      if (!target) return { ok: false, error: 'bad_url', elapsedMs: 0 }
      const allowed = await deps.permissions.check({ stationId, ...target })
      if (!allowed) return { ok: false, error: 'blocked', elapsedMs: 0 }
      try {
        return await deps.invoke<RealHttpResult>('realnet_http', {
          projectId: deps.projectId,
          req,
        })
      } catch (err) {
        return { ok: false, error: `bridge: ${String(err)}`, elapsedMs: 0 }
      }
    },

    mqttOpen(id, stationId, opts, events) {
      const rustId = nextRustSessionId++
      sessions.set(id, { rustId, events })
      void (async () => {
        await listening
        const host = `${opts.host}:${opts.port}`
        const allowed = await deps.permissions.check({
          stationId,
          host,
          kind: opts.tls ? 'MQTTS' : 'MQTT',
        })
        if (sessions.get(id)?.rustId !== rustId) return
        if (!allowed) {
          sessions.delete(id)
          await events.onConnectFailed(-1, 'blocked')
          return
        }
        byRustId.set(rustId, events)
        await deps.invoke('realnet_mqtt_open', {
          sessionId: rustId,
          projectId: deps.projectId,
          opts,
        })
      })().catch((err: unknown) => {
        byRustId.delete(rustId)
        void Promise.resolve(events.onConnectFailed(-1, `bridge: ${String(err)}`)).catch(() => {})
      })
    },

    mqttPublish(id, topic, payload, qos, retain) {
      const sessionId = rust(id)
      if (sessionId !== undefined) {
        void deps
          .invoke('realnet_mqtt_publish', { sessionId, topic, payload, qos, retain })
          .catch(() => {})
      }
    },

    mqttSubscribe(id, filter, qos) {
      const sessionId = rust(id)
      if (sessionId !== undefined) {
        void deps.invoke('realnet_mqtt_subscribe', { sessionId, filter, qos }).catch(() => {})
      }
    },

    mqttUnsubscribe(id, filter) {
      const sessionId = rust(id)
      if (sessionId !== undefined) {
        void deps.invoke('realnet_mqtt_unsubscribe', { sessionId, filter }).catch(() => {})
      }
    },

    mqttClose(id) {
      const sessionId = rust(id)
      sessions.delete(id)
      if (sessionId === undefined) return
      byRustId.delete(sessionId)
      void deps.invoke('realnet_mqtt_close', { sessionId }).catch(() => {})
    },

    dispose() {
      disposed = true
      for (const { rustId } of sessions.values()) {
        void deps.invoke('realnet_mqtt_close', { sessionId: rustId }).catch(() => {})
      }
      sessions.clear()
      byRustId.clear()
      unlisten?.()
    },
  }
}
