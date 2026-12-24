import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import type { Plugin } from 'vite'

/**
 * Pyodide (Raspberry Pi Tier 1, ADR-047) ships with the app and with the shared project page
 * (ADR-113): its runtime files are served from node_modules in dev and copied to `pyodide/` in a
 * build, so nothing comes from another site at run time. Used by both `vite.config.ts` files.
 */
const PYODIDE_FILES = [
  'pyodide.asm.mjs',
  'pyodide.asm.wasm',
  'python_stdlib.zip',
  'pyodide-lock.json',
  'pyodide.mjs',
]

export function pyodideAssets(): Plugin {
  const require = createRequire(import.meta.url)
  const dir = dirname(
    require.resolve('pyodide/package.json', {
      paths: [fileURLToPath(new URL('../../packages/emulators', import.meta.url))],
    }),
  )
  let outDir = 'dist'
  return {
    name: 'cirku-pyodide-assets',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      server.middlewares.use('/pyodide/', (req, res, next) => {
        const name = (req.url ?? '').split('?')[0]!.replace(/^\//, '')
        if (!PYODIDE_FILES.includes(name)) return next()
        const type = name.endsWith('.wasm')
          ? 'application/wasm'
          : name.endsWith('.mjs')
            ? 'text/javascript'
            : name.endsWith('.json')
              ? 'application/json'
              : 'application/zip'
        res.setHeader('Content-Type', type)
        res.end(readFileSync(join(dir, name)))
      })
    },
    closeBundle() {
      const target = join(outDir, 'pyodide')
      if (!existsSync(outDir)) return
      mkdirSync(target, { recursive: true })
      for (const name of PYODIDE_FILES) cpSync(join(dir, name), join(target, name))
    },
  }
}
