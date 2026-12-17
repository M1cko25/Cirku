import pluginVue from 'eslint-plugin-vue'
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript'
import prettier from 'eslint-config-prettier'

export default defineConfigWithVueTs(
  {
    ignores: [
      '**/dist/**',
      '**/node_modules/**',
      '**/target/**',
      '**/coverage/**',
      'apps/desktop/src-tauri/**',
      // Toolchain downloads and unpacked archives (prefetch-toolchains.mjs), git-ignored
      'apps/desktop/build/**',
      'assets-src/**',
      'tools/**',
      'vault/**',
      'supabase/**',
      // Local benchmark output (tools/perf/sim-bench.mjs), git-ignored
      'apps/desktop/perf/.bench/**',
    ],
  },
  pluginVue.configs['flat/recommended'],
  vueTsConfigs.recommended,
  {
    files: [
      'packages/sim-core/**/*.ts',
      'packages/parts/src/sdk/**/*.ts',
      'packages/parts/src/behaviours/**/*.ts',
      'packages/parts/src/spec/**/*.ts',
      'packages/parts/src/custom/**/*.ts',
    ],
    rules: {
      // sim-core and Part SDK behaviours stay UI-free and deterministic (AGENTS.md)
      'no-restricted-imports': [
        'error',
        { patterns: ['vue', '@vue/*', '@tresjs/*', 'three', '@tauri-apps/*'] },
      ],
      'no-restricted-globals': ['error', 'window', 'document'],
      'no-restricted-properties': [
        'error',
        { object: 'Math', property: 'random', message: 'Use the seeded RNG in sim-core.' },
        { object: 'Date', property: 'now', message: 'Use the virtual clock in sim-core.' },
      ],
    },
  },
  {
    // shadcn-vue generated primitives use single-word names and optional class props
    files: ['apps/desktop/src/components/ui/**/*.vue'],
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/require-default-prop': 'off',
    },
  },
  prettier,
)
