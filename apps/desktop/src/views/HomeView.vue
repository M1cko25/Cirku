<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { CirkuTestScene } from '@cirku/scene'
import { usePlatform } from '@cirku/ui'
import { useProjectStore } from '../stores/project'
import { runWebviewCheck, type CheckResult } from '../diagnostics/webviewCheck'

const platform = usePlatform()
const store = useProjectStore()
const version = ref('')
const checks = ref<CheckResult[]>([])

onMounted(async () => {
  version.value = await platform.appVersion()
  checks.value = await runWebviewCheck()
  console.info('[cirku] webview check', JSON.stringify(checks.value))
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
    <section
      v-if="checks.length"
      class="absolute bottom-4 left-4 rounded-md bg-black/60 px-3 py-2 text-xs"
      aria-label="Webview check"
    >
      <h2 class="mb-1 font-semibold">Webview check</h2>
      <ul>
        <li v-for="c in checks" :key="c.name">
          <span :class="c.ok ? 'text-green-400' : 'text-amber-400'">{{ c.ok ? '✓' : '!' }}</span>
          {{ c.name }}: <span class="text-neutral-300">{{ c.detail }}</span>
        </li>
      </ul>
    </section>
  </main>
</template>
