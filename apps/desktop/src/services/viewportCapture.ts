/** The 3D viewport registers how to grab a thumbnail; cloud sync uses it (step 4.4). */
type CaptureFn = () => Promise<Blob | null>

let capture: CaptureFn | null = null

export function setViewportCapture(fn: CaptureFn | null): void {
  capture = fn
}

export async function captureViewportThumbnail(): Promise<Blob | null> {
  if (!capture) return null
  try {
    return await capture()
  } catch {
    return null
  }
}
