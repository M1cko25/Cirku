<script setup lang="ts">
import { useEditorStore } from '@/stores/editor'

const editorStore = useEditorStore()
</script>

<template>
  <Transition
    enter-active-class="transition duration-150 ease-out"
    enter-from-class="opacity-0 translate-y-1"
    leave-active-class="transition duration-200 ease-in"
    leave-to-class="opacity-0 translate-y-1"
  >
    <div
      v-if="!editorStore.cameraHintDismissed"
      class="pointer-events-none rounded-full bg-cirku-inverse/90 px-3.5 py-1.5 text-[11px] font-medium tracking-wide text-white shadow-sm select-none"
    >
      Left-drag orbit · Right-drag pan · Scroll zoom · F focus
    </div>
  </Transition>
</template>
