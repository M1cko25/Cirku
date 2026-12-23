<script setup lang="ts">
/**
 * The Cirku logo: the app icon (`src-tauri/icons/app-icon.svg`), standing still. For the
 * animated version shown while loading, use `CirkuLoader.vue`.
 */
withDefaults(defineProps<{ size?: number }>(), { size: 26 })
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 1024 1024" class="shrink-0" aria-hidden="true">
    <rect width="1024" height="1024" rx="224" fill="#14161a" />
    <circle
      cx="512"
      cy="512"
      r="300"
      fill="none"
      stroke="#1f6feb"
      stroke-width="72"
      stroke-dasharray="1500 400"
      transform="rotate(35 512 512)"
    />
    <circle cx="512" cy="512" r="70" fill="#3fb950" />
    <path d="M512 512 L760 300" stroke="#3fb950" stroke-width="40" stroke-linecap="round" />
    <circle cx="760" cy="300" r="48" fill="#3fb950" />
  </svg>
</template>
