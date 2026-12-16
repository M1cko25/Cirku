<script setup lang="ts">
import { Check } from '@lucide/vue'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { GRAPHICS_SETTING_OPTIONS } from '@/services/graphicsQuality'
import { useEditorStore } from '@/stores/editor'
import { useGraphicsStore } from '@/stores/graphics'

const editorStore = useEditorStore()
const graphicsStore = useGraphicsStore()
</script>

<template>
  <Dialog :open="editorStore.settingsOpen" @update:open="editorStore.setSettingsOpen">
    <DialogContent class="sm:max-w-md bg-cirku-panel border-cirku-border">
      <DialogHeader>
        <DialogTitle class="text-[15px] font-semibold text-cirku-text">Settings</DialogTitle>
        <DialogDescription class="text-xs text-cirku-muted">
          These settings are saved on this computer.
        </DialogDescription>
      </DialogHeader>

      <section aria-labelledby="settings-graphics-heading" class="space-y-2">
        <div class="flex items-baseline justify-between">
          <h3 id="settings-graphics-heading" class="text-[13px] font-medium text-cirku-text">
            Graphics
          </h3>
          <span class="text-[11px] text-cirku-muted">Now: {{ graphicsStore.label }}</span>
        </div>
        <p class="text-[11px] text-cirku-muted">
          Changes how the 3D view looks and how fast it draws. It never changes simulation results.
        </p>

        <div role="radiogroup" aria-labelledby="settings-graphics-heading" class="space-y-1.5">
          <button
            v-for="option in GRAPHICS_SETTING_OPTIONS"
            :key="option.value"
            type="button"
            role="radio"
            :aria-checked="graphicsStore.setting === option.value"
            :data-testid="`graphics-${option.value}`"
            :class="[
              'flex w-full items-start gap-2.5 rounded-md border px-3 py-2 text-left transition-colors',
              graphicsStore.setting === option.value
                ? 'border-brand bg-brand-subtle'
                : 'border-cirku-border hover:bg-cirku-subtle',
            ]"
            @click="graphicsStore.setSetting(option.value)"
          >
            <span
              :class="[
                'mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full border',
                graphicsStore.setting === option.value
                  ? 'border-brand bg-brand text-white'
                  : 'border-cirku-border-strong',
              ]"
              aria-hidden="true"
            >
              <Check v-if="graphicsStore.setting === option.value" class="size-2.5" />
            </span>
            <span class="min-w-0">
              <span class="block text-xs font-medium text-cirku-text">
                {{ option.label }}
                <span v-if="option.value === 'auto'" class="font-normal text-cirku-muted">
                  (default)
                </span>
              </span>
              <span class="block text-[11px] leading-snug text-cirku-muted">
                {{ option.description }}
              </span>
            </span>
          </button>
        </div>
      </section>
    </DialogContent>
  </Dialog>
</template>
