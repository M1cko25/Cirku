import type { ViewportNetworkOverlay } from '@cirku/scene'
import { computed, type ComputedRef } from 'vue'
import { partProperty } from '@/composables/useNetworkView'
import { WIFI_ROUTER_PART_ID } from '@/services/networkFormat'
import { useEditorStore } from '@/stores/editor'
import { useNetworkStore } from '@/stores/network'
import { useProjectStore } from '@/stores/project'

type Vec3 = [number, number, number]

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
    }
  })
}
