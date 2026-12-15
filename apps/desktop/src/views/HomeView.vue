<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { CirkuTestScene } from '@cirku/scene'
import { usePlatform } from '@cirku/ui'
import { useProjectStore } from '../stores/project'

const platform = usePlatform()
const store = useProjectStore()
const version = ref('')

onMounted(async () => {
  version.value = await platform.appVersion()
})
</script>

<template>
  <main class="relative h-full w-full overflow-hidden bg-neutral-900 text-neutral-100">
    <CirkuTestScene />
    <header
      class="pointer-events-none absolute left-4 top-4 rounded-md bg-black/50 px-3 py-2 text-sm"
    >
      <h1 class="text-base font-semibold">Cirku</h1>
      <p class="text-neutral-300">
        {{ store.project.name }} · v{{ version }} · {{ platform.kind }}
      </p>
    </header>
  </main>
</template>
