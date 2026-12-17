import { effectScope, watch } from 'vue'
import type { Platform } from '@cirku/ui'
import { isPiPartId, piFilesOf, piHostname, PI_HOME } from '@/services/piFiles'
import { pipCommand, SITE_PACKAGES_DIR } from '@/services/pipInstall'
import { PiShell, type PiFs } from '@/services/piShell'
import type { useProjectStore } from '@/stores/project'
import type { useSimulationStore } from '@/stores/simulation'

/**
 * One Terminal session per Raspberry Pi, kept while the bottom panel lives so the scrollback
 * survives tab switches. Wires the pure `PiShell` to the project files and the simulation:
 * program output (the Pi's serial lines) prints in the Terminal whether the run came from
 * `python3 <file>` or the top bar Run button.
 */

const MAX_SCROLLBACK = 200_000

export interface PiTerminalSession {
  readonly piId: string
  readonly shell: PiShell
  /** Everything written so far (replayed when the terminal view mounts). */
  readonly scrollback: () => string
  /** Live output; returns an unsubscribe function. */
  attach(sink: (ansi: string) => void): () => void
}

export interface PiTerminalHost {
  session(piId: string): PiTerminalSession | null
  dispose(): void
}

export interface PiTerminalHostDeps {
  readonly projectStore: ReturnType<typeof useProjectStore>
  readonly simStore: ReturnType<typeof useSimulationStore>
  readonly platform: Platform
  readonly fetch?: typeof fetch
}

export function createPiTerminalHost(deps: PiTerminalHostDeps): PiTerminalHost {
  const { projectStore, simStore, platform } = deps
  const doFetch: typeof fetch = deps.fetch ?? ((...args) => fetch(...args))
  const sessions = new Map<string, PiTerminalSession>()

  const toProjectPath = (piId: string, piPath: string) =>
    `${piId}/${piPath.slice(PI_HOME.length + 1)}`

  function create(piId: string): PiTerminalSession | null {
    const part = projectStore.project.parts.find((p) => p.id === piId)
    if (!part || !isPiPartId(part.partId)) return null

    let scrollback = ''
    const sinks = new Set<(ansi: string) => void>()
    const write = (ansi: string) => {
      const clearAt = ansi.lastIndexOf('\x1b[3J')
      scrollback = clearAt >= 0 ? ansi.slice(clearAt + 4) : scrollback + ansi
      if (scrollback.length > MAX_SCROLLBACK) scrollback = scrollback.slice(-MAX_SCROLLBACK / 2)
      for (const sink of sinks) sink(ansi)
    }

    const fs: PiFs = {
      list: () => piFilesOf(projectStore.project, piId),
      write: (piPath, content) => projectStore.setFileContent(toProjectPath(piId, piPath), content),
      remove: (piPath) => {
        projectStore.run('write_file', { path: toProjectPath(piId, piPath), content: null })
      },
      get readOnly() {
        return projectStore.readOnly
      },
    }

    const sitePrefix = `${piId}/${SITE_PACKAGES_DIR}/`
    const shell = new PiShell({
      hostname: piHostname(part),
      fs,
      write,
      actions: {
        runFile: (piPath) => {
          simStore.setPiEntry(piId, piPath)
          return simStore.startOrResume(platform)
        },
        stop: () => simStore.stop(),
        isSimActive: () => simStore.isLive,
        pip: (args, print) =>
          pipCommand(args, {
            fetch: doFetch,
            print,
            fs: {
              list: () => {
                const out: Record<string, string> = {}
                for (const f of projectStore.project.files) {
                  if (f.path.startsWith(sitePrefix))
                    out[f.path.slice(sitePrefix.length)] = f.content
                }
                return out
              },
              write: (rel, content) => projectStore.setFileContent(`${sitePrefix}${rel}`, content),
            },
          }),
      },
    })
    shell.start()
    if (simStore.isLive) shell.beginRun('main.py')

    const session: PiTerminalSession = {
      piId,
      shell,
      scrollback: () => scrollback,
      attach(sink) {
        sinks.add(sink)
        return () => sinks.delete(sink)
      },
    }
    sessions.set(piId, session)
    return session
  }

  function session(piId: string): PiTerminalSession | null {
    return sessions.get(piId) ?? create(piId)
  }

  const scope = effectScope(true)
  scope.run(() => {
    watch(
      () => simStore.isLive,
      (live) => {
        for (const s of sessions.values()) {
          if (live) s.shell.beginRun('main.py')
          else s.shell.endRun()
        }
        if (!live) {
          for (const p of projectStore.project.parts) {
            if (isPiPartId(p.partId)) simStore.setPiEntry(p.id, null)
          }
        }
      },
    )
    // Forget sessions of Pis that were removed from the project.
    watch(
      () => projectStore.project.parts,
      (parts) => {
        for (const id of [...sessions.keys()]) {
          if (!parts.some((p) => p.id === id)) sessions.delete(id)
        }
      },
    )
  })

  const offSerial = simStore.onSerialLine((boardId, line) => {
    const part = projectStore.project.parts.find((p) => p.id === boardId)
    if (!part || !isPiPartId(part.partId)) return
    session(boardId)?.shell.printOutput(line.text)
  })

  return {
    session,
    dispose() {
      offSerial()
      scope.stop()
      sessions.clear()
    },
  }
}
