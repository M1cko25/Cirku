<script setup lang="ts">
import type { HTMLAttributes } from 'vue'
import { cn } from 'cn'

const props = defineProps<{ class?: HTMLAttributes['class'] }>()
</script>

<template>
  <span
    data-slot="dropdown-menu-shortcut"
    :class="cn('ml-auto pl-6 font-mono text-[11px] tracking-tight text-cirku-muted', props.class)"
  >
    <slot />
  </span>
</template>
