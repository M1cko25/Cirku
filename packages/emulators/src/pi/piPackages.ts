/**
 * Python packages a Pi script needs that Pyodide ships as separate wheels (9.4, ADR-096). They are
 * **not** bundled with the app (numpy ~3 MB, opencv-python ~11 MB): the guest loads them from the
 * Pyodide CDN the first time a script imports them, after the app asked the user (see the
 * download prompt of the Camera job). `picamera2` needs numpy; `cv2` needs numpy and OpenCV.
 */
export interface PiPackage {
  readonly name: string
  readonly approxMb: number
  /** Matches an import of the package in a script. */
  readonly pattern: RegExp
}

export const PI_WHEEL_PACKAGES: readonly PiPackage[] = [
  { name: 'numpy', approxMb: 3, pattern: /\b(?:import|from)\s+(?:numpy|picamera2|cv2)\b/ },
  { name: 'opencv-python', approxMb: 11, pattern: /\b(?:import|from)\s+cv2\b/ },
]

/** Wheel packages the given script sources import (numpy first). */
export function piPackagesFor(sources: readonly string[]): string[] {
  const text = sources.join('\n')
  return PI_WHEEL_PACKAGES.filter((p) => p.pattern.test(text)).map((p) => p.name)
}

export function piPackagesDownloadMb(names: readonly string[]): number {
  return PI_WHEEL_PACKAGES.filter((p) => names.includes(p.name)).reduce((s, p) => s + p.approxMb, 0)
}
