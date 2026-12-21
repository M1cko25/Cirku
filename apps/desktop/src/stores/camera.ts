import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { cameraSourceLabel, type CameraPictureSource } from '@cirku/parts/camera'
import type { Platform } from '@cirku/ui'
import type { CameraFrameRequest } from '@cirku/parts/camera'
import { CameraFeed, type FeedFrame } from '@/services/cameraFeed'
import {
  FpsMeter,
  listProjectCameras,
  lowGraphicsNote,
  snapshotDefaultPath,
  snapshotFileName,
} from '@/services/cameraPanel'
import { getEffectiveManifestCatalog } from '@/services/partsCatalog'
import { encodePng } from '@/services/pngEncode'
import type { CameraListItem, CameraLiveFrame } from '@/types/camera'
import { useEditorStore } from '@/stores/editor'
import { useGraphicsStore } from '@/stores/graphics'
import { useProjectFilesStore } from '@/stores/projectFiles'
import { useProjectStore } from '@/stores/project'
import { useSimulationStore } from '@/stores/simulation'
import { useToastsStore } from '@/stores/toasts'

/** The panel redraws at most this often; the Low graphics level slows it to 5 fps (section C). */
const PREVIEW_INTERVAL_MS: Readonly<Record<'low' | 'medium' | 'high', number>> = {
  low: 200,
  medium: 1000 / 15,
  high: 1000 / 30,
}

/**
 * Cameras in the app (Phase 9 UI v1, section C; steps 9.2, 9.5): the picture of each camera for the
 * Camera panel, the picker, the webcam / file feeds and snapshots. The picture itself is made by the
 * viewport (3D scene), `CameraFeed` (webcam, files) or the simulation (what the firmware captured).
 */
export const useCameraStore = defineStore('camera', () => {
  const projectStore = useProjectStore()
  const simStore = useSimulationStore()
  const graphicsStore = useGraphicsStore()
  const editorStore = useEditorStore()
  const filesStore = useProjectFilesStore()
  const toasts = useToastsStore()

  const cameras = computed<CameraListItem[]>(() =>
    listProjectCameras(projectStore.parts, getEffectiveManifestCatalog()),
  )
  const pickedId = ref<string | null>(null)
  /** The camera the panel shows: the picked one, else the selected camera part, else the first. */
  const activeId = computed<string | null>(() => {
    const list = cameras.value
    if (pickedId.value && list.some((c) => c.id === pickedId.value)) return pickedId.value
    const selected = editorStore.selectedPartId
    if (selected && list.some((c) => c.id === selected)) return selected
    return list[0]?.id ?? null
  })
  const activeCamera = computed(() => cameras.value.find((c) => c.id === activeId.value) ?? null)

  /** Tab open or window popped out: the viewport renders the preview of the active camera. */
  const panelOpen = ref(false)
  const popout = ref(false)
  const previewWanted = computed(() => panelOpen.value || popout.value)
  const previewId = computed(() => (previewWanted.value ? activeId.value : null))

  const frames = shallowRef<Record<string, CameraLiveFrame>>({})
  const fps = ref<Record<string, number | null>>({})
  /** Why a camera fell back to the 3D scene ("Webcam permission was refused ..."). */
  const fallback = ref<Record<string, string>>({})
  const fileNames = ref<Record<string, string>>({})
  const levelNote = computed(() =>
    activeCamera.value ? lowGraphicsNote(graphicsStore.level, activeCamera.value.mode) : null,
  )

  const meters = new Map<string, FpsMeter>()
  const lastShown = new Map<string, number>()
  const seqs = new Map<string, number>()
  const files = new Map<string, File>()
  const feeds = new Map<string, CameraFeed>()

  function setFrame(id: string, frame: FeedFrame, nowMs = performance.now()): void {
    const gap = PREVIEW_INTERVAL_MS[graphicsStore.level]
    const last = lastShown.get(id)
    if (last !== undefined && nowMs - last < gap * 0.9) return
    lastShown.set(id, nowMs)
    const seq = (seqs.get(id) ?? 0) + 1
    seqs.set(id, seq)
    const meter = meters.get(id) ?? new FpsMeter()
    meters.set(id, meter)
    meter.tick(nowMs)
    frames.value = {
      ...frames.value,
      [id]: {
        width: frame.width,
        height: frame.height,
        data: new Uint8ClampedArray(
          frame.data.buffer.slice(
            frame.data.byteOffset,
            frame.data.byteOffset + frame.width * frame.height * 4,
          ),
        ),
        seq,
      },
    }
    fps.value = { ...fps.value, [id]: meter.fps(nowMs) }
  }

  function clearFrames(): void {
    frames.value = {}
    fps.value = {}
    meters.clear()
    lastShown.clear()
    seqs.clear()
  }

  // --- picking a camera / a source -------------------------------------------------------------

  function pick(id: string | null): void {
    pickedId.value = id
  }

  /** Picks a source for a camera. Webcam asks the OS for permission now, and only now. */
  async function chooseSource(id: string, source: CameraPictureSource): Promise<void> {
    if (simStore.isEditingLocked) return
    delete fallback.value[id]
    fallback.value = { ...fallback.value }
    projectStore.run('set_part_property', { id, key: 'picture_source', value: source })
    await syncFeeds(true)
  }

  function chooseFile(id: string, file: File): void {
    files.set(id, file)
    fileNames.value = { ...fileNames.value, [id]: file.name }
    feeds.get(id)?.stop()
    feeds.delete(id)
    void syncFeeds(true)
  }

  function fileNameOf(id: string): string | undefined {
    return fileNames.value[id]
  }

  function sourceLabel(cam: CameraListItem): string {
    return cameraSourceLabel(cam.source, fileNames.value[cam.id])
  }

  function failBackToScene(id: string, message: string): void {
    fallback.value = { ...fallback.value, [id]: message }
    feeds.get(id)?.stop()
    feeds.delete(id)
    if (!simStore.isEditingLocked) {
      projectStore.run('set_part_property', { id, key: 'picture_source', value: 'scene' })
    }
  }

  /**
   * Starts or stops the webcam / file feeds: a feed runs while its camera uses that source and the
   * simulation is live or the panel shows it (or `force`: the user just picked it).
   */
  async function syncFeeds(force = false): Promise<void> {
    const ids = new Set<string>()
    for (const cam of cameras.value) {
      ids.add(cam.id)
      const live = cam.source === 'webcam' || cam.source === 'file'
      const wanted = live && (simStore.isLive || previewId.value === cam.id || force)
      const feed = feeds.get(cam.id)
      if (!wanted) {
        if (feed) {
          feed.stop()
          feeds.delete(cam.id)
        }
        continue
      }
      if (feed?.running) continue
      const next =
        feed ??
        new CameraFeed((f) => {
          setFrame(cam.id, f)
          if (simStore.isLive) {
            simStore.pushCameraFrame(cam.id, {
              width: f.width,
              height: f.height,
              data: f.data,
            })
          }
        })
      feeds.set(cam.id, next)
      next.setFps(graphicsStore.level === 'low' ? 5 : 15)
      if (cam.source === 'webcam') {
        const result = await next.startWebcam()
        if (!result.ok) failBackToScene(cam.id, result.message)
        else if (!(simStore.isLive || previewId.value === cam.id)) {
          next.stop() // permission is granted; the camera light goes off until it is needed
          feeds.delete(cam.id)
        }
      } else {
        const file = files.get(cam.id)
        if (!file) continue // "Choose an image or video file" is shown in the panel
        const result = await next.startFile(file)
        if (!result.ok) {
          fallback.value = { ...fallback.value, [cam.id]: result.message }
          feeds.delete(cam.id)
        }
      }
    }
    for (const [id, feed] of feeds) {
      if (!ids.has(id)) {
        feed.stop()
        feeds.delete(id)
      }
    }
  }

  function stopAllFeeds(): void {
    for (const feed of feeds.values()) feed.stop()
    feeds.clear()
  }

  // --- what the viewport / simulation hand in --------------------------------------------------

  /** The simulation asks for a picture (lockstep); the viewport answered with `frame`. */
  function onLockstepFrame(req: CameraFrameRequest, frame: FeedFrame | null): void {
    if (frame) setFrame(req.cameraId, frame)
  }

  // --- snapshot ---------------------------------------------------------------------------------

  /** Saves the camera's current picture as a PNG, offering the project's folder. */
  async function snapshot(platform: Platform, id = activeId.value): Promise<string | null> {
    const frame = id ? frames.value[id] : undefined
    const cam = cameras.value.find((c) => c.id === id)
    if (!frame || !cam) {
      toasts.show('There is no picture to save yet.', 'error')
      return null
    }
    const name = snapshotFileName(projectStore.project.name, cam.name, new Date())
    const path = await platform.saveFileDialog({
      title: 'Save camera snapshot',
      defaultPath: snapshotDefaultPath(filesStore.currentFilePath, name),
      filters: [{ name: 'PNG picture', extensions: ['png'] }],
    })
    if (!path) return null
    await platform.writeBinaryFile(path, encodePng(frame.data, frame.width, frame.height))
    toasts.show('Snapshot saved.', 'success')
    return path
  }

  function reset(): void {
    stopAllFeeds()
    clearFrames()
    fallback.value = {}
  }

  return {
    cameras,
    activeId,
    activeCamera,
    pickedId,
    panelOpen,
    popout,
    previewWanted,
    previewId,
    frames,
    fps,
    fallback,
    fileNames,
    levelNote,
    pick,
    setFrame,
    clearFrames,
    chooseSource,
    chooseFile,
    fileNameOf,
    sourceLabel,
    syncFeeds,
    stopAllFeeds,
    onLockstepFrame,
    snapshot,
    reset,
  }
})
