import type {
  RealHttpRequest,
  RealHttpResult,
  RealMqttEvents,
  RealMqttOptions,
  RealNetTransport,
} from '@cirku/emulators'
import type { MqttQos } from '@cirku/sim-core'

/**
 * Real-internet bridge across the worker boundary (Phase 8, ADR-077). The simulation worker
 * cannot call Tauri, so the main thread implements `RealNetHostApi` (see
 * `services/realNet/realNetHost.ts`) and hands it to the worker as a Comlink proxy; the worker
 * turns it back into the `RealNetTransport` its guest boards use.
 *
 * MQTT sessions are named by ids the worker picks; Comlink keeps calls in order, so a publish sent
 * right after an open always arrives after it.
 */
export interface RealNetHostApi {
  http(stationId: string, req: RealHttpRequest): Promise<RealHttpResult>
  mqttOpen(id: number, stationId: string, opts: RealMqttOptions, events: RealMqttEvents): void
  mqttPublish(id: number, topic: string, payload: number[], qos: MqttQos, retain: boolean): void
  mqttSubscribe(id: number, filter: string, qos: MqttQos): void
  mqttUnsubscribe(id: number, filter: string): void
  mqttClose(id: number): void
}

/** A host's methods may return promises when they come through Comlink. */
type Awaitable<T> = {
  [K in keyof T]: T[K] extends (...a: infer A) => infer R ? (...a: A) => R | Promise<unknown> : T[K]
}

/**
 * `wrapEvents` makes the MQTT callbacks callable from the other side (`Comlink.proxy` in the
 * worker, identity in process).
 */
export function transportFromHost(
  host: Awaitable<RealNetHostApi>,
  wrapEvents: (events: RealMqttEvents) => RealMqttEvents = (e) => e,
): RealNetTransport {
  let nextId = 1
  const fire = (p: unknown) => void Promise.resolve(p).catch(() => {})
  return {
    http: (stationId, req) => Promise.resolve(host.http(stationId, req)) as Promise<RealHttpResult>,
    mqttOpen(stationId, opts, events) {
      const id = nextId++
      fire(host.mqttOpen(id, stationId, opts, wrapEvents(events)))
      return {
        publish: (topic, payload, qos, retain) =>
          fire(host.mqttPublish(id, topic, payload, qos, retain)),
        subscribe: (filter, qos) => fire(host.mqttSubscribe(id, filter, qos)),
        unsubscribe: (filter) => fire(host.mqttUnsubscribe(id, filter)),
        close: () => fire(host.mqttClose(id)),
      }
    },
  }
}
