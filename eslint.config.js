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
      'assets-src/**',
      'tools/**',
      'vault/**',
      'supabase/**',
    ],
  },
  pluginVue.configs['flat/recommended'],
  vueTsConfigs.recommended,
  {
    files: ['packages/sim-core/**/*.ts'],
    rules: {
      // sim-core stays UI-free and deterministic (AGENTS.md)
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
  prettier,
)
