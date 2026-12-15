import { defineStore } from 'pinia'
import { ref } from 'vue'
import { createEmptyProject } from '@cirku/project-format'

/** Holds the open project. Becomes the command-backed store in step 1.5. */
export const useProjectStore = defineStore('project', () => {
  const project = ref(createEmptyProject())
  return { project }
})
