<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import type { CameraLiveFrame } from '@/types/camera'

/** Draws the newest picture of a camera into a canvas, keeping its aspect ratio. */
const props = defineProps<{ frame: CameraLiveFrame | null }>()

const canvas = ref<HTMLCanvasElement | null>(null)

function draw() {
  const el = canvas.value
  const frame = props.frame
  if (!el || !frame) return
  if (el.width !== frame.width) el.width = frame.width
  if (el.height !== frame.height) el.height = frame.height
  const ctx = el.getContext('2d')
  if (!ctx) return
  ctx.putImageData(
    new ImageData(frame.data as Uint8ClampedArray<ArrayBuffer>, frame.width, frame.height),
    0,
    0,
  )
}

onMounted(draw)
watch(() => props.frame?.seq, draw)
</script>

<template>
  <canvas
    ref="canvas"
    class="max-h-full max-w-full rounded bg-black object-contain"
    :style="frame ? { aspectRatio: `${frame.width} / ${frame.height}` } : undefined"
    data-testid="camera-picture"
    role="img"
    aria-label="What the camera sees"
  />
</template>
