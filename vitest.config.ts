import { defineConfig } from 'vitest/config'

// One Vitest run for the whole monorepo: each app and package is a project.
export default defineConfig({
  test: {
    projects: ['apps/*', 'packages/*'],
  },
})
