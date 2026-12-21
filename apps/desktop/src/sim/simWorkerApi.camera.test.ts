import { describe, expect, it } from 'vitest'
import { createSimWorkerTarget } from './simWorkerApi'

describe('pushCameraFrame', () => {
  it('is accepted before a session exists', () => {
    const api = createSimWorkerTarget()
    expect(() =>
      api.pushCameraFrame('cam1', { width: 2, height: 2, data: new Uint8Array(16) }, 5),
    ).not.toThrow()
  })
})
