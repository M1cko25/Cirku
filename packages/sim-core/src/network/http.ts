import type { NetworkModel, TcpConnection } from './networkModel'
import { utf8Encode, utf8Length } from './utf8'

/**
 * HTTP endpoint mock and client (step 5.4, ADR-043). A request and its response each travel as one
 * TCP message whose size is the HTTP/1.1 text encoding. The mock answers from user routes
 * (method + path, status, headers, body, extra delay) and has two built-ins: `GET /time` (sim time
 * as JSON) and `POST /echo`.
 */

export const HTTP_HOST = 'api.cirku.local'
export const HTTP_IP = '10.77.0.3'

export interface HttpRequest {
  readonly method: string
  /** Path with query, e.g. `/api/temp?room=1`. */
  readonly path: string
  readonly host: string
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
}

export interface HttpResponse {
  readonly status: number
  readonly headers: Readonly<Record<string, string>>
  readonly body: string
}

export interface HttpRoute {
  readonly method: string
  /** Exact path, or a prefix ending in `*` (`/api/*`). Query strings are ignored for matching. */
  readonly path: string
  readonly status?: number
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: string
  /** Server think time before the response is sent. */
  readonly delayMs?: number
}

export interface HttpLogEntry {
  readonly atNs: bigint
  readonly from: string
  readonly request: HttpRequest
  readonly status: number
}

const STATUS_TEXT: Record<number, string> = {
  200: 'OK',
  201: 'Created',
  204: 'No Content',
  400: 'Bad Request',
  404: 'Not Found',
  500: 'Internal Server Error',
}

function headerBytes(headers: Readonly<Record<string, string>>): number {
  let n = 0
  for (const [k, v] of Object.entries(headers)) n += utf8Length(`${k}: ${v}\r\n`)
  return n
}

export function httpRequestSize(r: HttpRequest): number {
  const body = utf8Length(r.body)
  return (
    utf8Length(`${r.method} ${r.path} HTTP/1.1\r\nHost: ${r.host}\r\n`) +
    headerBytes(r.headers) +
    (body ? utf8Length(`Content-Length: ${body}\r\n`) : 0) +
    2 +
    body
  )
}

export function httpResponseSize(r: HttpResponse): number {
  const body = utf8Length(r.body)
  return (
    utf8Length(`HTTP/1.1 ${r.status} ${STATUS_TEXT[r.status] ?? ''}\r\n`) +
    headerBytes(r.headers) +
    utf8Length(`Content-Length: ${body}\r\n\r\n`) +
    body
  )
}

function pathOnly(path: string): string {
  const q = path.indexOf('?')
  return q < 0 ? path : path.slice(0, q)
}

export class HttpMockServer {
  readonly host: string
  readonly #net: NetworkModel
  #routes: HttpRoute[] = []
  readonly #log: HttpLogEntry[] = []

  constructor(net: NetworkModel, options: { host?: string; ip?: string; port?: number } = {}) {
    this.#net = net
    this.host = options.host ?? HTTP_HOST
    net.addHost(this.host, options.ip ?? HTTP_IP)
    net.listenTcp(this.host, options.port ?? 80, {
      onConnection: (conn) => ({
        onData: (data) => this.#handle(conn, data as HttpRequest),
      }),
    })
  }

  setRoutes(routes: readonly HttpRoute[]): void {
    this.#routes = [...routes]
  }

  requests(): readonly HttpLogEntry[] {
    return this.#log
  }

  respond(req: HttpRequest): { response: HttpResponse; delayMs: number } {
    const path = pathOnly(req.path)
    const route = this.#routes.find(
      (r) =>
        r.method.toUpperCase() === req.method.toUpperCase() &&
        (r.path.endsWith('*') ? path.startsWith(r.path.slice(0, -1)) : r.path === path),
    )
    if (route) {
      return {
        response: {
          status: route.status ?? 200,
          headers: { 'Content-Type': 'application/json', ...route.headers },
          body: route.body ?? '',
        },
        delayMs: route.delayMs ?? 0,
      }
    }
    if (req.method === 'GET' && path === '/time') {
      const ms = Number(this.#net.nowNs / 1_000_000n)
      return {
        response: {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ simTimeMs: ms }),
        },
        delayMs: 0,
      }
    }
    if (req.method === 'POST' && path === '/echo') {
      return {
        response: {
          status: 200,
          headers: { 'Content-Type': req.headers['Content-Type'] ?? 'text/plain' },
          body: req.body,
        },
        delayMs: 0,
      }
    }
    return {
      response: { status: 404, headers: { 'Content-Type': 'text/plain' }, body: 'Not Found' },
      delayMs: 0,
    }
  }

  #handle(conn: TcpConnection, req: HttpRequest): void {
    const { response, delayMs } = this.respond(req)
    this.#log.push({
      atNs: this.#net.nowNs,
      from: conn.remoteIp,
      request: req,
      status: response.status,
    })
    const send = () => {
      conn.send(response, httpResponseSize(response), {
        app: 'HTTP',
        summary: `${response.status} ${req.method} ${req.path}`,
        detail: {
          method: req.method,
          url: `http://${req.host}${req.path}`,
          status: response.status,
          headers: response.headers,
          payload: Array.from(utf8Encode(response.body).subarray(0, 1024)),
        },
      })
      conn.close()
    }
    if (delayMs > 0) this.#net.after(BigInt(Math.round(delayMs * 1e6)), send)
    else send()
  }
}

export type HttpResult =
  | { readonly ok: true; readonly response: HttpResponse; readonly elapsedNs: bigint }
  | { readonly ok: false; readonly error: string }

export function parseUrl(url: string): { host: string; port: number; path: string } | null {
  const m = /^http:\/\/([^/:]+)(?::(\d+))?(\/.*)?$/.exec(url)
  if (!m) return null
  return { host: m[1]!, port: m[2] ? Number(m[2]) : 80, path: m[3] ?? '/' }
}

/**
 * One HTTP request from a node (ESP32 `HTTPClient`, Pi `requests`). `done` runs when the response
 * arrives or the request fails (connection refused, no network, timeout).
 */
export function httpRequest(
  net: NetworkModel,
  node: string,
  req: { method: string; url: string; headers?: Record<string, string>; body?: string },
  done: (result: HttpResult) => void,
  timeoutMs = 5000,
): void {
  const target = parseUrl(req.url)
  if (!target) {
    done({ ok: false, error: 'bad_url' })
    return
  }
  const startNs = net.nowNs
  let finished = false
  const finish = (r: HttpResult) => {
    if (finished) return
    finished = true
    done(r)
  }
  net.after(BigInt(timeoutMs) * 1_000_000n, () => finish({ ok: false, error: 'timeout' }))
  const request: HttpRequest = {
    method: req.method.toUpperCase(),
    path: target.path,
    host: target.host,
    headers: req.headers ?? {},
    body: req.body ?? '',
  }
  net.connectTcp(node, target.host, target.port, {
    onOpen: (c) =>
      c.send(request, httpRequestSize(request), {
        app: 'HTTP',
        summary: `${request.method} ${target.host}${request.path}`,
        detail: {
          method: request.method,
          url: req.url,
          headers: request.headers,
          payload: Array.from(utf8Encode(request.body).subarray(0, 1024)),
        },
      }),
    onData: (data) =>
      finish({ ok: true, response: data as HttpResponse, elapsedNs: net.nowNs - startNs }),
    onClose: (reason) => {
      if (reason !== 'closed' && reason !== 'local') finish({ ok: false, error: reason })
    },
  })
}
