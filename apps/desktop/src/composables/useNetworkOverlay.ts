import { sceneryModels } from '@/services/worldService'
import type { SceneModel } from '@cirku/project-format'
import type { RoomBounds, ViewportNetworkOverlay } from '@cirku/scene'
import { computed, type ComputedRef } from 'vue'
import { partProperty } from '@/composables/useNetworkView'
import { WIFI_ROUTER_PART_ID } from '@/services/networkFormat'
import { useEditorStore } from '@/stores/editor'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'

type Vec3 = [number, number, number]

/**
 * Floor rectangle covered by the visible room models (their footprint after the yaw rotation),
 * or null when the project has none. The Wi-Fi rings fade outside it.
 */
export function roomBoundsFromModels(models: readonly SceneModel[] | undefined): RoomBounds | null {
  let bounds = null as RoomBounds | null
  for (const m of models ?? []) {
    if (m.role !== 'room' || !m.visible) continue
    const [qx, qy, qz, qw] = m.transform.rotation
    const yaw = Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qy * qy + qz * qz))
    const hx = (m.sizeM[0] * m.transform.scale) / 2
    const hz = (m.sizeM[2] * m.transform.scale) / 2
    const c = Math.abs(Math.cos(yaw))
    const s = Math.abs(Math.sin(yaw))
    const ex = c * hx + s * hz
    const ez = s * hx + c * hz
    const [x, , z] = m.transform.position
    bounds = {
      minX: Math.min(bounds?.minX ?? Infinity, x - ex),
      maxX: Math.max(bounds?.maxX ?? -Infinity, x + ex),
      minZ: Math.min(bounds?.minZ ?? Infinity, z - ez),
      maxZ: Math.max(bounds?.maxZ ?? -Infinity, z + ez),
    }
  }
  return bounds
}

/**
 * 3D Wi-Fi overlay (Network and Dashboard v1, section A): range rings under the selected router,
 * and while running a line from each connected device to its router, coloured by signal.
 */
export function useNetworkOverlay(): ComputedRef<ViewportNetworkOverlay | null> {
  const project = useProjectStore()
  const editor = useEditorStore()
  const network = useNetworkStore()
  return computed(() => {
    const parts = project.project.parts
    const routers = parts.filter((p) => p.partId === WIFI_ROUTER_PART_ID)
    if (routers.length === 0) return null
    const live = network.state
    const byId = new Map(parts.map((p) => [p.id, p]))
    const links: ViewportNetworkOverlay['links'][number][] = []
    for (const st of live?.stations ?? []) {
      if (st.status !== 'connected' || !st.routerId || st.rssiDbm === null) continue
      const device = byId.get(st.id)
      const router = byId.get(st.routerId)
      if (!device || !router) continue
      links.push({
        from: router.transform.position as Vec3,
        to: device.transform.position as Vec3,
        rssiDbm: st.rssiDbm,
      })
    }
    return {
      routers: routers.map((r) => {
        const tx = partProperty(r, 'tx_power_dbm')
        const liveRouter = live?.routers.find((x) => x.id === r.id)
        return {
          id: r.id,
          position: r.transform.position as Vec3,
          txPowerDbm: typeof tx === 'number' ? tx : 20,
          selected: editor.selectedPartId === r.id,
          enabled: liveRouter ? liveRouter.enabled : partProperty(r, 'enabled') !== false,
        }
      }),
      links,
      roomBounds: roomBoundsFromModels(sceneryModels(project.project)),
    }
  })
}
