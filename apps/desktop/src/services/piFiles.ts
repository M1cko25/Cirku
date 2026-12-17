import type { PartInstance, ProjectDocument } from '@cirku/project-format'

/**
 * Raspberry Pi files (Network and Dashboard v1, section F). Each Pi's files live in the project's
 * `files` under `<part id>/`, e.g. `pi-1/main.py`; on the Pi they are `/home/pi/<rest>`.
 */
export const PI_PART_IDS: ReadonlySet<string> = new Set(['pi4b', 'pi5'])

export const PI_HOME = '/home/pi'

export function isPiPartId(partId: string): boolean {
  return PI_PART_IDS.has(partId)
}

export function piFilePrefix(piId: string): string {
  return `${piId}/`
}

export function piMainFile(piId: string): string {
  return `${piId}/main.py`
}

/** Hostname shown in the Terminal prompt (`pi@cirku-pi4:~ $`). */
export function piHostname(part: Pick<PartInstance, 'partId'>): string {
  return part.partId === 'pi5' ? 'cirku-pi5' : 'cirku-pi4'
}

export const DEFAULT_PI_MAIN = `# main.py — runs on this Raspberry Pi when you press Run.
from gpiozero import LED
from signal import pause

led = LED(17)
led.blink(on_time=0.5, off_time=0.5)
print("Blinking GPIO17")
pause()
`

/** Project-relative path → path on the Pi. */
export function piPathOf(piId: string, projectPath: string): string {
  return `${PI_HOME}/${projectPath.slice(piFilePrefix(piId).length)}`
}

/** All files of one Pi, keyed by their path on the Pi (`/home/pi/...`). */
export function piFilesOf(
  project: Pick<ProjectDocument, 'files'>,
  piId: string,
): Record<string, string> {
  const prefix = piFilePrefix(piId)
  const out: Record<string, string> = {}
  for (const f of project.files) {
    if (f.path.startsWith(prefix)) out[piPathOf(piId, f.path)] = f.content
  }
  return out
}
