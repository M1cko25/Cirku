import { GuestChannelClient } from '../guest/channel'
import type { GuestInit } from '../guest/GuestEmulator'
import { CIRKU_BOOT_PY, CIRKU_PY_LIB, CIRKU_PYTHON_MODULES } from './python'
import { PI_SITE_PACKAGES } from './piProfile'
import { piPackagesFor } from './piPackages'

/**
 * Guest side of a Raspberry Pi (Tier 1, ADR-047): runs inside the Pi's own worker, loads Pyodide,
 * installs Cirku's Python modules and runs the user's `main.py`. Every hardware or network call
 * the script makes becomes a blocking system call to the simulation (`../guest/channel.ts`).
 */

/** The part of Pyodide's API the guest uses. */
export interface PyodideLike {
  registerJsModule(name: string, module: object): void
  runPython(code: string, options?: { filename?: string }): unknown
  loadPackage(
    names: string | string[],
    options?: {
      messageCallback?: (message: string) => void
      errorCallback?: (message: string) => void
    },
  ): Promise<unknown>
  setStdout(options: { write: (buffer: Uint8Array) => number }): void
  setStderr(options: { write: (buffer: Uint8Array) => number }): void
  FS: {
    mkdirTree(path: string): void
    writeFile(path: string, data: string): void
  }
}

export type LoadPyodide = (options: {
  indexURL?: string
  env?: Record<string, string>
  fullStdLib?: boolean
  /** Where wheels that are not bundled (numpy, opencv-python) are downloaded from. */
  packageBaseUrl?: string
}) => Promise<PyodideLike>

function dirname(path: string): string {
  const i = path.lastIndexOf('/')
  return i > 0 ? path.slice(0, i) : '/'
}

export async function runPiGuest(
  init: GuestInit,
  loadPyodide: LoadPyodide,
  indexURL?: string,
  packageBaseUrl?: string,
): Promise<void> {
  const client = new GuestChannelClient(init.sab)
  const decoder = new TextDecoder()
  let py: PyodideLike
  try {
    py = await loadPyodide({
      indexURL,
      packageBaseUrl,
      env: { PYTHONHASHSEED: '0', HOME: '/home/pi', USER: 'pi' },
    })
  } catch (err) {
    client.post({ op: 'exit', code: 1, error: `Python failed to start: ${String(err)}` })
    return
  }
  const write = (buffer: Uint8Array) => {
    client.call({ op: 'print', text: decoder.decode(buffer) })
    return buffer.length
  }
  py.setStdout({ write })
  py.setStderr({ write })
  py.registerJsModule('_cirku', {
    call: (json: string) =>
      JSON.stringify(client.call(JSON.parse(json) as Record<string, unknown>)),
  })
  for (const [path, source] of Object.entries(CIRKU_PYTHON_MODULES)) {
    const full = `${CIRKU_PY_LIB}/${path}`
    py.FS.mkdirTree(dirname(full))
    py.FS.writeFile(full, source)
  }
  for (const [path, content] of Object.entries(init.files ?? {})) {
    py.FS.mkdirTree(dirname(path))
    py.FS.writeFile(path, content)
  }
  const program = typeof init.program === 'string' ? init.program : decoder.decode(init.program)
  py.FS.mkdirTree('/home/pi')
  // The program to run is main.py unless the Terminal's `python3 <file>` picked another file.
  if (!init.files?.['/home/pi/main.py']) py.FS.writeFile('/home/pi/main.py', program)
  py.FS.mkdirTree(PI_SITE_PACKAGES)

  // numpy and opencv-python are separate wheels (not bundled): load what the scripts import (9.4).
  const needed = piPackagesFor([
    typeof init.program === 'string' ? init.program : decoder.decode(init.program),
    ...Object.values(init.files ?? {}),
  ])
  const notes: string[] = []
  if (needed.length > 0) {
    try {
      await py.loadPackage(needed, {
        messageCallback: (m) => {
          if (/^(?:Loaded|Didn't find|Package .* loaded)/.test(m)) notes.push(m)
        },
        errorCallback: (m) => notes.push(m),
      })
    } catch (err) {
      notes.push(`Could not load ${needed.join(', ')}: ${String(err)}`)
    }
  }

  client.call({ op: 'ready' })
  for (const line of notes) client.call({ op: 'print', text: `[cirku] ${line}\n` })
  let code = 1
  let error = ''
  try {
    py.runPython(
      `import sys, os\nsys.path.insert(0, ${JSON.stringify(CIRKU_PY_LIB)})\nsys.path.append(${JSON.stringify(PI_SITE_PACKAGES)})\nos.chdir('/home/pi')\n` +
        CIRKU_BOOT_PY.replace('CIRKU_SEED', String(init.seed >>> 0)),
    )
    const result = py.runPython(
      `import cirku._runner\ncirku._runner.run(${JSON.stringify(program)}, 'main.py')`,
    ) as { toJs?: () => unknown } | undefined
    const value = (result?.toJs ? result.toJs() : result) as [number, string] | undefined
    code = Number(value?.[0] ?? 0)
    error = String(value?.[1] ?? '')
  } catch (err) {
    error = err instanceof Error ? err.message : String(err)
  }
  client.post({ op: 'exit', code, error: code === 0 ? undefined : error || undefined })
}
