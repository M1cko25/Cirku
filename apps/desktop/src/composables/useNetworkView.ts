import { computed } from 'vue'
import type { PartInstance } from '@cirku/project-format'
import type { SimRouterState, SimStationState } from '@/sim/simTypes'
import {
  isWifiBoard,
  stationDot,
  stationStatusLabel,
  WIFI_ROUTER_PART_ID,
  type StationDot,
} from '@/services/networkFormat'
import { getCatalogPart } from '@/services/partsCatalog'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'

export interface RouterRow {
  readonly id: string
  readonly name: string
  readonly ssid: string
  readonly connected: number
  readonly enabled: boolean
  readonly outage: SimRouterState['outage']
  /** Live data from the running network (false = project data only). */
  readonly live: boolean
}

export interface DeviceRow {
  readonly id: string
  readonly name: string
  readonly partId: string
  readonly dot: StationDot
  readonly statusLabel: string
  readonly ip: string | null
  readonly rssiDbm: number | null
  /** Wired device (Ethernet shield): MAC address instead of a signal. */
  readonly mac: string | null
  readonly wired: boolean
  readonly station: SimStationState | null
}

/** Effective part property (instance override, else the part.json default). */
export function partProperty(part: PartInstance, key: string): unknown {
  if (Object.hasOwn(part.properties, key)) return part.properties[key]
  return getCatalogPart(part.partId)?.properties[key]
}

/**
 * Routers and Wi-Fi devices for the NETWORK panel: the project's parts, merged with live
 * network state while the simulation runs (offline otherwise).
 */
export function useNetworkView() {
  const projectStore = useProjectStore()
  const networkStore = useNetworkStore()

  const routers = computed<RouterRow[]>(() => {
    const live = networkStore.state
    const liveById = new Map((live?.routers ?? []).map((r) => [r.id, r]))
    return projectStore.project.parts
      .filter((p) => p.partId === WIFI_ROUTER_PART_ID)
      .map((p) => {
        const r = liveById.get(p.id)
        return {
          id: p.id,
          name: p.name,
          ssid: r?.ssid ?? String(partProperty(p, 'ssid') ?? ''),
          connected: r?.connected ?? 0,
          enabled: r ? r.enabled : partProperty(p, 'enabled') !== false,
          outage: r?.outage ?? null,
          live: Boolean(r),
        }
      })
  })

  const devices = computed<DeviceRow[]>(() => {
    const stations = networkStore.stationsById
    return projectStore.project.parts
      .filter((p) => isWifiBoard(p.partId))
      .map((p) => {
        const s = networkStore.state ? (stations[p.id] ?? null) : null
        return {
          id: p.id,
          name: p.name,
          partId: p.partId,
          dot: stationDot(s?.status),
          statusLabel: stationStatusLabel(s?.status),
          ip: s?.ip ?? null,
          rssiDbm: s?.rssiDbm ?? null,
          mac: s?.mac ?? null,
          wired: p.partId === 'shield_ethernet',
          station: s,
        }
      })
  })

  return { routers, devices }
}
