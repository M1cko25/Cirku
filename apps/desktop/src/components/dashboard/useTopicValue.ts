import { computed, type MaybeRefOrGetter, toValue } from 'vue'
import { useNetworkStore } from '@/stores/network'
import { useSimulationStore } from '@/stores/simulation'

/**
 * Live data of one MQTT topic for a dashboard widget: the last payload while a simulation runs
 * (null when stopped or nothing has been published yet), its history and the sim clock.
 */
export function useTopicValue(topic: MaybeRefOrGetter<string>) {
  const networkStore = useNetworkStore()
  const simStore = useSimulationStore()

  const live = computed(() => simStore.isLive)
  const payload = computed<string | null>(() => {
    if (!live.value) return null
    const name = toValue(topic).trim()
    if (!name) return null
    return networkStore.state?.topics.find((t) => t.topic === name)?.payload ?? null
  })
  const history = computed(() => {
    const name = toValue(topic).trim()
    return live.value && name ? networkStore.topicHistory[name] : undefined
  })
  const nowSec = computed(() => Number(simStore.simTimeNs) / 1e9)

  return { live, payload, history, nowSec }
}
