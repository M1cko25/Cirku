<script setup lang="ts">
import { computed } from 'vue'
import type { PartPin } from '@cirku/parts'
import ManualLink from '@/components/common/ManualLink.vue'
import { Separator } from '@/components/ui/separator'
import { partManualPath } from '@/services/manual'
import type { CatalogPartItem } from '@/types/parts'

const props = defineProps<{
  part: CatalogPartItem
}>()

const manualPath = computed(() => partManualPath(props.part))

const categoryLabel = computed(() => {
  const raw = props.part.category
  return raw.charAt(0).toUpperCase() + raw.slice(1)
})

function pinDotClass(pin: PartPin): string {
  switch (pin.type) {
    case 'power':
      return 'bg-red-500'
    case 'gnd':
      return 'bg-zinc-900'
    case 'digital':
    case 'onewire':
    case 'i2c':
    case 'spi':
    case 'uart':
    case 'ethernet':
      return 'bg-emerald-600'
    case 'analog':
    case 'pwm':
      return 'bg-amber-500'
    default:
      return 'bg-zinc-400'
  }
}

function pinTypeText(pin: PartPin): string {
  if (pin.type === 'nc') return 'nc'
  if (typeof pin.voltage === 'number' && pin.voltage > 0) {
    return `${pin.type} · ${pin.voltage} V`
  }
  return pin.type
}

const shortcuts = [
  { key: 'R', label: 'Rotate 90°' },
  { key: 'Shift', label: 'Place freely' },
  { key: 'Esc', label: 'Cancel' },
] as const
</script>

<template>
  <div class="space-y-4 p-3.5">
    <!-- Placing header: thumbnail, title, category + fidelity -->
    <div class="flex items-start gap-2.5">
      <div
        class="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-cirku-subtle p-1"
      >
        <img
          v-if="part.thumbnailUrl"
          :src="part.thumbnailUrl"
          :alt="part.displayName"
          draggable="false"
          class="max-h-full max-w-full object-contain"
        />
        <span v-else class="font-mono text-[10px] text-cirku-muted">{{ part.id }}</span>
      </div>

      <div class="min-w-0 flex-1 space-y-1">
        <h3 class="text-[14px] leading-snug font-semibold text-cirku-text">
          Placing {{ part.displayName }}
        </h3>
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[11px] text-cirku-muted">{{ categoryLabel }}</span>
          <span
            class="rounded-full bg-cirku-subtle px-2 py-0.5 text-[10px] font-medium text-cirku-muted"
          >
            {{ part.fidelity }}
          </span>
          <ManualLink
            v-if="manualPath"
            class="ml-auto"
            :path="manualPath"
            :about="part.displayName"
          />
        </div>
      </div>
    </div>

    <Separator class="bg-cirku-border" />

    <!-- Pins list -->
    <section class="space-y-2">
      <div class="flex items-center justify-between">
        <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Pins</h4>
        <span class="font-mono text-[10px] text-cirku-muted">{{ part.pins.length }}</span>
      </div>

      <p v-if="part.pins.length === 0" class="text-xs text-cirku-muted">No electrical pins</p>

      <ul v-else class="max-h-60 space-y-1.5 overflow-y-auto pr-1">
        <li
          v-for="pin in part.pins"
          :key="pin.id"
          class="flex items-center justify-between gap-2 text-xs"
        >
          <span class="flex min-w-0 items-center gap-2 font-medium text-cirku-text">
            <span :class="['size-2 shrink-0 rounded-full', pinDotClass(pin)]" aria-hidden="true" />
            <span class="truncate">{{ pin.label || pin.id }}</span>
          </span>
          <span class="shrink-0 font-mono text-[11px] text-cirku-muted">
            {{ pinTypeText(pin) }}
          </span>
        </li>
      </ul>
    </section>

    <Separator class="bg-cirku-border" />

    <!-- Shortcuts box -->
    <section class="space-y-2">
      <h4 class="text-[10px] font-semibold uppercase tracking-wider text-cirku-muted">Shortcuts</h4>
      <div class="space-y-2 rounded-lg border border-cirku-border bg-cirku-subtle/50 p-2.5">
        <div
          v-for="item in shortcuts"
          :key="item.key"
          class="flex items-center gap-2.5 text-xs text-cirku-text"
        >
          <kbd
            class="inline-flex min-w-7 items-center justify-center rounded border border-cirku-border bg-cirku-panel px-1.5 py-0.5 font-sans text-[11px] font-medium text-cirku-text shadow-2xs"
          >
            {{ item.key }}
          </kbd>
          <span class="text-cirku-muted">{{ item.label }}</span>
        </div>
      </div>
    </section>
  </div>
</template>
