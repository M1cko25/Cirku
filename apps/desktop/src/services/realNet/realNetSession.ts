import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { ProjectDocument, RealNetworkSettings } from '@cirku/project-format'
import { isTauri } from '@cirku/ui'
import type { RealNetHostApi } from '@/sim/realNetBridge'
import {
  RealNetPermissions,
  createRealNetHost,
  type RealNetAnswer,
  type RealNetPermissionRequest,
} from './realNetHost'

/**
 * One simulation run's real-internet bridge (Phase 8, ADR-077): the main-thread host plus the
 * safety gate (8.6). Created on Run when the project's switch is on, disposed on Stop.
 */
export interface RealNetSession {
  readonly host: RealNetHostApi
  readonly permissions: RealNetPermissions
  dispose(): void
}

type RealNetPrompt = (req: RealNetPermissionRequest) => Promise<RealNetAnswer>

/** The first-time dialog registers itself here; without it unknown hosts are blocked. */
let prompt: RealNetPrompt | null = null

export function setRealNetPrompt(next: RealNetPrompt | null): void {
  prompt = next
}

/** Settings after the user picked "Always for this project" for `host`. */
export function withHostAllowed(settings: RealNetworkSettings, host: string): RealNetworkSettings {
  const key = host.toLowerCase()
  const bare = key.replace(/:\d+$/, '')
  let found = false
  const hosts = settings.hosts.map((h) => {
    const k = h.host.toLowerCase()
    if (k !== key && k !== bare) return h
    found = true
    return { ...h, allowed: true }
  })
  if (!found) hosts.push({ host, route: 'real', allowed: true })
  return { ...settings, hosts }
}

interface ProjectAccess {
  readonly project: ProjectDocument
  run(name: string, input: unknown): unknown
}

export function createRealNetSession(store: ProjectAccess): RealNetSession | null {
  const settings = store.project.realNetwork
  if (!settings?.enabled || !isTauri()) return null
  const projectId = store.project.id
  const permissions = new RealNetPermissions({
    allowedHosts: settings.hosts.filter((h) => h.allowed).map((h) => h.host),
    prompt: (req) => (prompt ? prompt(req) : Promise.resolve('block')),
    onAlways: (host) => {
      const current = store.project.realNetwork
      if (current) store.run('set_real_network', withHostAllowed(current, host))
    },
  })
  const host = createRealNetHost({
    invoke: (cmd, args) => invoke(cmd, args),
    listen: (event, handler) => listen(event, handler),
    projectId,
    permissions,
  })
  return { host, permissions, dispose: () => host.dispose() }
}
