import { onBeforeUnmount, watch } from 'vue'
import { useCameraStore } from '@/stores/camera'
import { useGraphicsStore } from '@/stores/graphics'
import { useSimulationStore } from '@/stores/simulation'

/**
 * Keeps the cameras of the project fed (9.2): starts and stops the webcam / file feeds as the
 * simulation runs or the Camera panel shows them, and forgets old pictures when a run ends.
 * Mounted once by the editor shell.
 */
export function useCameraRuntime(): void {
  const cameraStore = useCameraStore()
  const simStore = useSimulationStore()
  const graphicsStore = useGraphicsStore()

  // Choosing Webcam asks the OS for permission right then (section C), not before.
  watch(
    () => cameraStore.cameras.filter((c) => c.source === 'webcam').map((c) => c.id),
    (now, before) => {
      if (now.some((id) => !before.includes(id))) void cameraStore.syncFeeds(true)
    },
  )
  watch(
    () => [
      simStore.isLive,
      cameraStore.previewId,
      cameraStore.cameras.map((c) => `${c.id}:${c.source}`).join('|'),
      graphicsStore.level,
    ],
    () => void cameraStore.syncFeeds(),
  )
  watch(
    () => simStore.isLive,
    (live, wasLive) => {
      if (live && !wasLive) cameraStore.clearFrames()
    },
  )
  onBeforeUnmount(() => cameraStore.reset())
}
