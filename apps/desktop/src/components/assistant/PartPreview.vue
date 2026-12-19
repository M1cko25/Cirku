<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { buildSpecGeometry, renderSpecPreview, type PreviewPin } from '@cirku/parts/spec'
import type { CustomPartDraftData } from '@cirku/project-api'

/**
 * Turntable preview of a part the assistant proposes (step 6.8): the same headless renderer the
 * MCP preview uses, redrawn at a few angles a second, with a label on every pin.
 */
const props = defineProps<{ draft: CustomPartDraftData }>()

const WIDTH = 288
const HEIGHT = 176
const MAX_LABELLED_PINS = 40

const canvas = ref<HTMLCanvasElement | null>(null)
const showScript = ref(false)
const scriptLines = computed(() => (props.draft.behaviourScript ?? '').split('\n').length)
const yaw = ref(30)
const pins = ref<PreviewPin[]>([])
const geometry = computed(() => buildSpecGeometry(props.draft.spec))
const labelsShown = computed(() => pins.value.length <= MAX_LABELLED_PINS)
const sizeText = computed(() => {
  const [w, h, d] = geometry.value.boundsM
  return `${(w * 1000).toFixed(0)} × ${(d * 1000).toFixed(0)} × ${(h * 1000).toFixed(0)} mm`
})

function draw() {
  const el = canvas.value
  const ctx = el?.getContext('2d')
  if (!el || !ctx) return
  const image = renderSpecPreview(geometry.value, {
    width: WIDTH,
    height: HEIGHT,
    yawDeg: yaw.value,
    pinDots: true,
  })
  pins.value = [...image.pins]
  ctx.putImageData(new ImageData(new Uint8ClampedArray(image.rgba), WIDTH, HEIGHT), 0, 0)
}

let timer: ReturnType<typeof setInterval> | null = null
function start() {
  stop()
  draw()
  const reduced =
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  if (reduced) return
  timer = setInterval(() => {
    yaw.value = (yaw.value + 4) % 360
    draw()
  }, 90)
}
function stop() {
  if (timer) clearInterval(timer)
  timer = null
}

onMounted(start)
onBeforeUnmount(stop)
watch(() => props.draft, start)
</script>

<template>
  <figure class="px-3 py-2" data-testid="part-preview">
    <div class="relative overflow-hidden rounded-md border border-cirku-border bg-[#1e222e]">
      <canvas
        ref="canvas"
        :width="WIDTH"
        :height="HEIGHT"
        class="block w-full"
        :aria-label="`3D preview of ${draft.name}`"
        role="img"
      />
      <template v-if="labelsShown">
        <span
          v-for="pin in pins"
          :key="pin.id"
          class="pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-black/55 px-0.5 font-mono text-[7px] leading-tight text-amber-200"
          :style="{ left: `${(pin.x / WIDTH) * 100}%`, top: `${(pin.y / HEIGHT) * 100}%` }"
          data-testid="pin-label"
          >{{ pin.id }}</span
        >
      </template>
    </div>
    <figcaption class="mt-1 text-[10.5px] text-cirku-muted">
      {{ draft.name }} · {{ sizeText }} · {{ draft.pins.length }} pins
      <span v-if="!labelsShown">(too many to label)</span>
    </figcaption>
    <div
      v-if="draft.behaviourScript !== undefined"
      class="mt-1 text-[10.5px] text-cirku-muted"
      data-testid="script-note"
    >
      Includes a behaviour script ({{ scriptLines }} lines) ·
      <span :class="draft.scriptTest?.ok ? 'text-emerald-600' : 'text-red-600'">{{
        draft.scriptTest?.ok
          ? 'Test passed'
          : draft.scriptTest
            ? `Test failed: ${draft.scriptTest.message}`
            : 'Not tested'
      }}</span>
      · AI-made, unverified until you save it yourself ·
      <button type="button" class="cursor-pointer underline" @click="showScript = !showScript">
        {{ showScript ? 'Hide script' : 'View script' }}
      </button>
      <pre
        v-if="showScript"
        class="mt-1 max-h-40 overflow-auto rounded border border-cirku-border bg-cirku-subtle p-2 font-mono text-[10px] text-cirku-text"
        >{{ draft.behaviourScript }}</pre>
    </div>
  </figure>
</template>
