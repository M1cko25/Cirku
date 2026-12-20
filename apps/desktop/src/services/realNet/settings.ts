import type { ProjectDocument, RealNetworkSettings } from '@cirku/project-format'
import { parseHttpUrl } from '@cirku/sim-core'
import type { SimPacketRow } from '@/sim/simTypes'

/** Helpers for the Real network section, the status chip and the first-time prompt (8.1-8.6). */

export const DEFAULT_REAL_NETWORK: RealNetworkSettings = {
  enabled: false,
  defaultRoute: 'real',
  hosts: [],
  secretNames: [],
}

export const SECRET_NAME_RE = /^[A-Z][A-Z0-9_]{0,63}$/

export type HostKind = 'HTTP' | 'HTTPS' | 'MQTT' | 'MQTTS'

/** `https://MyApp.com/path` or ` myapp.com ` -> `myapp.com`; keeps a port. Null when empty. */
export function normalizeHost(input: string): string | null {
  let h = input.trim().toLowerCase()
  h = h.replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
  h = h.split(/[/?#]/)[0] ?? ''
  h = h.replace(/^.*@/, '')
  return h.length > 0 && h.length <= 253 && !/\s/.test(h) ? h : null
}

/** Cirku's own names never leave the app (ADR-082). */
export function isCirkuHost(host: string): boolean {
  return host.replace(/:\d+$/, '').endsWith('.cirku.local')
}

/** Best guess of the kind of a host the user typed, from its port. Null = unknown. */
export function guessKind(host: string): HostKind | null {
  const port = /:(\d+)$/.exec(host)?.[1]
  if (port === '1883') return 'MQTT'
  if (port === '8883' || port === '8884') return 'MQTTS'
  if (port === '443') return 'HTTPS'
  if (port === '80') return 'HTTP'
  return null
}

/** Hosts the firmware reached for real, from the packet rows with `detail.real`. */
export function realHostsFromPackets(
  rows: readonly SimPacketRow[],
): { host: string; kind: HostKind }[] {
  const found = new Map<string, HostKind>()
  for (const r of rows) {
    const d = r.detail
    if (!d?.real) continue
    if (r.type === 'HTTP' && d.url) {
      const t = parseHttpUrl(d.url)
      if (!t) continue
      const host = t.port === (t.secure ? 443 : 80) ? t.host : `${t.host}:${t.port}`
      found.set(host.toLowerCase(), t.secure ? 'HTTPS' : 'HTTP')
    } else if (r.type === 'MQTT') {
      // The remote end is `host:port`; outgoing rows have it as `to`, incoming as `from`.
      const remote = /:\d+$/.test(r.to) && !r.to.startsWith(r.from) ? r.to : r.from
      const host = remote.toLowerCase()
      found.set(host, guessKind(host) ?? 'MQTT')
    }
  }
  return [...found].map(([host, kind]) => ({ host, kind }))
}

/**
 * Number of real calls so far, for the status bar chip (8.1): rows the boards sent out.
 * Responses and incoming MQTT messages are marked `incoming` and not counted, so one
 * HTTP request with its reply counts as 1 call.
 */
export function countRealRows(rows: readonly SimPacketRow[]): number {
  let n = 0
  for (const r of rows) if (r.detail?.real && !r.detail.incoming) n++
  return n
}

/**
 * A project made by someone else (shared link, template): the switch goes off and saved
 * "Always" answers are cleared, so nothing is sent until the user allows it (8.6).
 * Returns the same document when there was nothing to clear.
 */
export function clearForeignRealNetwork(doc: ProjectDocument): {
  doc: ProjectDocument
  changed: boolean
} {
  const rn = doc.realNetwork
  if (!rn) return { doc, changed: false }
  const changed = rn.enabled || rn.hosts.some((h) => h.allowed)
  if (!changed) return { doc, changed: false }
  return {
    doc: {
      ...doc,
      realNetwork: {
        ...rn,
        enabled: false,
        hosts: rn.hosts.map((h) => ({ host: h.host, route: h.route })),
      },
    },
    changed: true,
  }
}
