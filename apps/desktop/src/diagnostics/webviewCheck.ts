import { createRng } from '@cirku/sim-core'

export interface CheckResult {
  name: string
  ok: boolean
  detail: string
}

function checkWebGl(): CheckResult {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2')
  if (!gl) return { name: 'WebGL 2', ok: false, detail: 'not available' }
  const ext = gl.getExtension('WEBGL_debug_renderer_info')
  const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  return { name: 'WebGL 2', ok: true, detail: String(renderer) }
}

function checkWorker(): Promise<CheckResult> {
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./probe.worker.ts', import.meta.url), { type: 'module' })
    const timer = setTimeout(() => {
      worker.terminate()
      resolve({ name: 'Web Worker', ok: false, detail: 'no reply in 3 s' })
    }, 3000)
    worker.onmessage = (event: MessageEvent<{ values: number[] }>) => {
      clearTimeout(timer)
      worker.terminate()
      const rng = createRng(42)
      const expected = [rng.next(), rng.next(), rng.next()]
      const same = event.data.values.every((v, i) => v === expected[i])
      resolve({
        name: 'Web Worker',
        ok: same,
        detail: same ? 'seeded RNG matches main thread' : 'RNG mismatch',
      })
    }
    worker.onerror = (e) => {
      clearTimeout(timer)
      resolve({ name: 'Web Worker', ok: false, detail: e.message || 'error' })
    }
    worker.postMessage({ seed: 42 })
  })
}

async function checkWasm(): Promise<CheckResult> {
  try {
    const RAPIER = (await import('@dimforge/rapier3d-compat')).default
    await RAPIER.init()
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0, 1, 0))
    world.createCollider(RAPIER.ColliderDesc.ball(0.05), body)
    for (let i = 0; i < 30; i++) world.step()
    const y = body.translation().y
    world.free()
    return {
      name: 'WASM (Rapier)',
      ok: y < 1,
      detail: `v${RAPIER.version()}, ball fell to y=${y.toFixed(3)} m`,
    }
  } catch (e) {
    return { name: 'WASM (Rapier)', ok: false, detail: e instanceof Error ? e.message : String(e) }
  }
}

function checkSharedMemory(): CheckResult {
  const ok = typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated === true
  return {
    name: 'SharedArrayBuffer',
    ok,
    detail: ok ? 'available' : 'not available (needs cross-origin isolation; optional for now)',
  }
}

/** Phase 0 step 0.9: what the simulator needs from the system webview. */
export async function runWebviewCheck(): Promise<CheckResult[]> {
  return [checkWebGl(), await checkWorker(), await checkWasm(), checkSharedMemory()]
}
