<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import PrivacySwitches from '@/components/onboarding/PrivacySwitches.vue'
import { TOUR_STEPS } from '@/services/onboarding/content'
import { tipPosition, type Rect } from '@/services/onboarding/tipPosition'
import { useOnboardingStore } from '@/stores/onboarding'
import { useProjectFilesStore } from '@/stores/projectFiles'

/**
 * First-run tour (Phase 7 UI v1, section F): the "Help improve Cirku?" card (both switches off),
 * then 5 short tips with Next and Skip. Restart from Help.
 */
const onboarding = useOnboardingStore()
const filesStore = useProjectFilesStore()
/** Hold the tour while another startup dialog (crash recovery) is open: one modal at a time. */
const waiting = computed(() => filesStore.recoveryPrompt !== null)
const target = ref<Rect | null>(null)
const tip = computed(() =>
  onboarding.tourStep !== null && onboarding.tourStep >= 0 ? TOUR_STEPS[onboarding.tourStep] : null,
)
const position = computed(() =>
  tip.value && target.value
    ? tipPosition(target.value, tip.value.side, {
        width: window.innerWidth,
        height: window.innerHeight,
      })
    : null,
)

function measure() {
  const el = tip.value ? document.querySelector(`[data-tour="${tip.value.target}"]`) : null
  const r = el?.getBoundingClientRect()
  target.value = r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null
}

watch(
  () => onboarding.tourStep,
  () => void nextTick(measure),
)
onMounted(() => {
  window.addEventListener('resize', measure)
  void nextTick(measure)
})
onBeforeUnmount(() => window.removeEventListener('resize', measure))
</script>

<template>
  <!-- Privacy card -->
  <div
    v-if="!waiting && onboarding.tourStep === -1"
    class="fixed inset-0 z-[90] flex items-center justify-center bg-black/40"
    role="dialog"
    aria-modal="true"
    aria-labelledby="tour-privacy-title"
    data-testid="tour-privacy"
  >
    <div
      class="w-[420px] max-w-[92vw] space-y-4 rounded-lg border border-cirku-border bg-cirku-panel p-5 shadow-xl"
    >
      <div>
        <h2 id="tour-privacy-title" class="text-[15px] font-semibold text-cirku-text">
          Help improve Cirku?
        </h2>
        <p class="mt-1 text-xs text-cirku-muted">
          Both are off. Nothing is sent unless you turn them on.
        </p>
      </div>
      <PrivacySwitches />
      <div class="flex items-center justify-between pt-1">
        <button
          type="button"
          class="text-xs text-cirku-muted hover:text-cirku-text"
          data-testid="tour-skip"
          @click="onboarding.finishTour(true)"
        >
          Skip the tour
        </button>
        <Button size="sm" data-testid="tour-continue" @click="onboarding.nextTourStep()">
          Continue
        </Button>
      </div>
    </div>
  </div>

  <!-- Tips -->
  <template v-else-if="!waiting && tip">
    <div
      v-if="target"
      class="pointer-events-none fixed z-[89] rounded-md ring-2 ring-brand"
      :style="{
        left: `${target.x - 2}px`,
        top: `${target.y - 2}px`,
        width: `${target.width + 4}px`,
        height: `${target.height + 4}px`,
      }"
      aria-hidden="true"
    />
    <div
      class="fixed z-[90] w-64 space-y-2 rounded-lg border border-cirku-border bg-cirku-panel p-3 shadow-xl"
      :style="
        position
          ? { left: `${position.left}px`, top: `${position.top}px` }
          : { right: '16px', bottom: '48px' }
      "
      role="dialog"
      :aria-label="`Tour: ${tip.title}`"
      data-testid="tour-tip"
    >
      <div class="flex items-baseline justify-between">
        <h3 class="text-[13px] font-semibold text-cirku-text">{{ tip.title }}</h3>
        <span class="text-[11px] text-cirku-muted">
          {{ (onboarding.tourStep ?? 0) + 1 }} / {{ TOUR_STEPS.length }}
        </span>
      </div>
      <p class="text-xs leading-snug text-cirku-muted">{{ tip.body }}</p>
      <div class="flex items-center justify-between pt-1">
        <button
          type="button"
          class="text-xs text-cirku-muted hover:text-cirku-text"
          data-testid="tour-skip"
          @click="onboarding.finishTour(true)"
        >
          Skip
        </button>
        <Button size="sm" data-testid="tour-next" @click="onboarding.nextTourStep()">
          {{ onboarding.tourStep === TOUR_STEPS.length - 1 ? 'Done' : 'Next' }}
        </Button>
      </div>
    </div>
  </template>
</template>
