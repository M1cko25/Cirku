<script setup lang="ts">
import { Antenna, Box, Cpu, Sparkles, Store, Sun } from '@lucide/vue'
import { useEditorStore } from '@/stores/editor'
import { useMarketStore } from '@/stores/market'
import type { LeftTab } from '@/types/layout'

const editorStore = useEditorStore()
const market = useMarketStore()

/** Every rail button has the same fixed width and centred text, so no label can spill over. */
const BUTTON_CLASS =
  'flex w-13 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden rounded-lg py-2 transition-colors'
const LABEL_CLASS =
  'block w-full text-center text-[9.5px] leading-none font-semibold tracking-wide whitespace-nowrap uppercase'

const items: { id: LeftTab; label: string; icon: typeof Cpu }[] = [
  { id: 'parts', label: 'Parts', icon: Cpu },
  { id: 'scene', label: 'Scene', icon: Box },
  { id: 'world', label: 'World', icon: Sun },
  { id: 'network', label: 'Network', icon: Antenna },
]

function isActive(tab: LeftTab): boolean {
  return !editorStore.leftCollapsed && editorStore.activeLeftTab === tab
}
</script>

<template>
  <nav
    aria-label="Primary panels"
    data-tour="parts"
    class="flex w-14 shrink-0 flex-col items-center gap-1 border-r border-cirku-border bg-cirku-panel py-2 select-none"
  >
    <button
      v-for="item in items"
      :key="item.id"
      type="button"
      :aria-pressed="isActive(item.id)"
      :class="[
        BUTTON_CLASS,
        isActive(item.id)
          ? 'bg-brand-subtle text-brand'
          : 'text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
      ]"
      @click="editorStore.selectLeftTab(item.id)"
    >
      <component :is="item.icon" class="size-4.5" :stroke-width="1.8" />
      <span :class="LABEL_CLASS">{{ item.label }}</span>
    </button>
    <button
      type="button"
      data-testid="rail-assistant"
      :aria-pressed="editorStore.assistantOpen"
      aria-label="Assistant"
      :class="[
        BUTTON_CLASS,
        editorStore.assistantOpen
          ? 'bg-brand-subtle text-brand'
          : 'text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
      ]"
      @click="editorStore.toggleAssistant()"
    >
      <Sparkles class="size-4.5" :stroke-width="1.8" />
      <span :class="LABEL_CLASS">AI</span>
    </button>
    <button
      v-if="market.available"
      type="button"
      data-testid="rail-market"
      :aria-pressed="isActive('market')"
      aria-label="Marketplace"
      :class="[
        BUTTON_CLASS,
        isActive('market')
          ? 'bg-brand-subtle text-brand'
          : 'text-cirku-muted hover:bg-cirku-subtle hover:text-cirku-text',
      ]"
      @click="editorStore.selectLeftTab('market')"
    >
      <Store class="size-4.5" :stroke-width="1.8" />
      <span :class="LABEL_CLASS">Market</span>
    </button>
  </nav>
</template>
