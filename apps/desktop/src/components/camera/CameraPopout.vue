<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { X } from '@lucide/vue'
import CameraInfo from '@/components/camera/CameraInfo.vue'
import CameraPicture from '@/components/camera/CameraPicture.vue'
import { useCameraStore } from '@/stores/camera'

/** Pop out (section C): a small floating window you can move over the 3D view. */
const cameraStore = useCameraStore()
const cam = computed(() => cameraStore.activeCamera)
const frame = computed(() => (cam.value ? (cameraStore.frames[cam.value.id] ?? null) : null))

const pos = ref({ x: 16, y: 16 })
let drag: { dx: number; dy: number } | null = null

function onDown(event: PointerEvent) {
  drag = { dx: event.clientX - pos.value.x, dy: event.clientY - pos.value.y }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onUp)
}
function onMove(event: PointerEvent) {
  if (!drag) return
  pos.value = { x: Math.max(0, event.clientX - drag.dx), y: Math.max(0, event.clientY - drag.dy) }
}
function onUp() {
  drag = null
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerup', onUp)
}
onBeforeUnmount(onUp)
</script>

<template>
  <div
    v-if="cam"
    class="absolute z-20 w-72 overflow-hidden rounded-lg border border-cirku-border bg-cirku-panel shadow-xl"
    :style="{ left: `${pos.x}px`, top: `${pos.y}px` }"
    role="dialog"
    :aria-label="`${cam.name} camera`"
    data-testid="camera-popout-window"
  >
    <div
      class="flex h-7 cursor-move items-center justify-between border-b border-cirku-border px-2 text-[11px] font-medium text-cirku-text select-none"
      @pointerdown="onDown"
    >
      <span class="truncate">{{ cam.name }}</span>
      <button
        type="button"
        aria-label="Close pop-out"
        class="inline-flex size-5 items-center justify-center rounded text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text"
        data-testid="camera-popout-close"
        @pointerdown.stop
        @click="cameraStore.popout = false"
      >
        <X class="size-3" />
      </button>
    </div>
    <div class="flex items-center justify-center bg-black/80 p-1.5">
      <CameraPicture v-if="frame" :frame="frame" />
      <p v-else class="py-6 text-xs text-white/70">Waiting for the first picture…</p>
    </div>
    <CameraInfo :camera-id="cam.id" class="px-2 py-1.5" />
  </div>
</template>
