<script setup lang="ts">
import { useProjectFilesStore } from '@/stores/projectFiles'
import CirkuLoader from './CirkuLoader.vue'

const files = useProjectFilesStore()
</script>

<template>
  <div
    v-if="files.loadingStep"
    role="status"
    class="absolute inset-0 z-30 flex flex-col items-center justify-center gap-2 bg-cirku-viewport/85"
  >
    <CirkuLoader :size="64" label="Opening project" />
    <p class="text-xs text-cirku-muted">{{ files.loadingStep }}</p>
  </div>
</template>
