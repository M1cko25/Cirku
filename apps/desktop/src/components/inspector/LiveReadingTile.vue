<script setup lang="ts">
/** Big live value tile used by sensor readings and the bench supply (World and Custom Parts v1 A). */
defineProps<{
  label: string
  value: string
  unit?: string
  accent?: 'active' | 'normal'
}>()
</script>

<template>
  <div
    :class="[
      'rounded-lg border px-2.5 py-2',
      accent === 'active'
        ? 'border-brand/40 bg-brand-subtle'
        : 'border-cirku-border bg-cirku-subtle/60',
    ]"
  >
    <div class="text-[10px] font-medium text-cirku-muted">{{ label }}</div>
    <div class="mt-0.5 flex items-baseline gap-1 font-mono text-base font-semibold text-cirku-text">
      <span>{{ value }}</span>
      <span v-if="unit" class="text-xs font-normal text-cirku-muted">{{ unit }}</span>
    </div>
  </div>
</template>
