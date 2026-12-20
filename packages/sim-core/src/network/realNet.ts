/**
 * Real-internet bridge rules (Phase 8, step 8.1, ADR-077): which hosts a simulated board reaches
 * on the real internet and which stay on the built-in broker and HTTP mock, plus the per-board
 * rate limit of 8.6. Pure and deterministic; the bridge itself lives outside sim-core.
 */

export type RealNetRoute = 'real' | 'mock'

export interface RealNetHostRule {
  /** `myapp.com`, `*.myapp.com`, `localhost:3000`, `192.168.1.20`. */
  readonly host: string
  readonly route: RealNetRoute
}

export interface RealNetPolicy {
  readonly enabled: boolean
  /** Route for hosts with no rule ("Everything else"). */
  readonly defaultRoute: RealNetRoute
  readonly hosts: readonly RealNetHostRule[]
}

export const REAL_NET_OFF: RealNetPolicy = { enabled: false, defaultRoute: 'mock', hosts: [] }

/** Names that always belong to the simulated network (`broker.cirku.local`, `api.cirku.local`). */
export function isSimOnlyHost(host: string): boolean {
  const h = host.toLowerCase()
  return h.endsWith('.cirku.local') || h === 'cirku.local'
}

/** `localhost`, loopback and private LAN addresses (8.3): reach the user's own PC or network. */
export function isLocalHost(host: string): boolean {
  const h = host.toLowerCase()
  if (h === 'localhost' || h === '::1' || h === '[::1]') return true
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
}

function splitRule(rule: string): { host: string; port: number | null } {
  const r = rule.trim().toLowerCase()
  const m = /^(.*?)(?::(\d+))?$/.exec(r)
  return { host: m?.[1] ?? r, port: m?.[2] ? Number(m[2]) : null }
}

/** The rule for `host:port`, most specific first (host+port, exact host, then `*.` wildcards). */
export function findHostRule(
  policy: RealNetPolicy,
  host: string,
  port: number,
): RealNetHostRule | null {
  const h = host.toLowerCase()
  let best: { rule: RealNetHostRule; score: number } | null = null
  for (const rule of policy.hosts) {
    const r = splitRule(rule.host)
    if (r.port !== null && r.port !== port) continue
    let score: number
    if (r.host === h) score = 100
    else if (r.host.startsWith('*.') && h.endsWith(r.host.slice(1))) score = r.host.length
    else continue
    if (r.port !== null) score += 1000
    if (!best || score > best.score) best = { rule, score }
  }
  return best?.rule ?? null
}

/**
 * Where a call to `host:port` goes. Off, `*.cirku.local` names and hosts the simulated network itself
 * knows (`simKnows`, e.g. another board) always stay simulated.
 */
export function routeFor(
  policy: RealNetPolicy,
  host: string,
  port: number,
  simKnows = false,
): RealNetRoute {
  if (!policy.enabled || simKnows || isSimOnlyHost(host)) return 'mock'
  return findHostRule(policy, host, port)?.route ?? policy.defaultRoute
}

/** Most real calls (requests, publishes) one board may send per simulated second (8.6). */
export const REAL_NET_RATE_PER_SEC = 10

/**
 * Token bucket over simulated time: `burst` calls at once, refilled at `perSec`. Deterministic, so
 * a runaway `loop()` is cut off the same way every run.
 */
export class RateLimiter {
  readonly #perSec: number
  readonly #burst: number
  readonly #buckets = new Map<string, { tokens: number; atNs: bigint }>()

  constructor(perSec = REAL_NET_RATE_PER_SEC, burst = perSec) {
    this.#perSec = perSec
    this.#burst = burst
  }

  /** Takes one token for `key` at `nowNs`; false = over the limit. */
  take(key: string, nowNs: bigint): boolean {
    const b = this.#buckets.get(key) ?? { tokens: this.#burst, atNs: nowNs }
    const elapsedS = Number(nowNs - b.atNs) / 1e9
    const tokens = Math.min(this.#burst, b.tokens + Math.max(0, elapsedS) * this.#perSec)
    const ok = tokens >= 1
    this.#buckets.set(key, { tokens: ok ? tokens - 1 : tokens, atNs: nowNs })
    return ok
  }
}

/** `http(s)://host[:port]/path` split for routing; `null` for anything else. */
export function parseHttpUrl(
  url: string,
): { secure: boolean; host: string; port: number; path: string } | null {
  const m = /^(https?):\/\/(\[[^\]]+\]|[^/:?#]+)(?::(\d+))?([/?#].*)?$/i.exec(url.trim())
  if (!m) return null
  const secure = m[1]!.toLowerCase() === 'https'
  return {
    secure,
    host: m[2]!,
    port: m[3] ? Number(m[3]) : secure ? 443 : 80,
    path: m[4] ?? '/',
  }
}
