/** True when the browser can make a WebGL context (otherwise the viewer shows the fallback). */
export function hasWebGl(): boolean {
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    const ok = gl !== null
    // Release the context straight away so the real canvas is not short of them.
    ;(gl as WebGL2RenderingContext | null)?.getExtension('WEBGL_lose_context')?.loseContext()
    return ok
  } catch {
    return false
  }
}
