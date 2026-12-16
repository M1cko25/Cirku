import * as Comlink from 'comlink'
import { createSimWorkerTarget } from './simWorkerApi'

// The whole simulation (emulators, part bridges, world, circuit solve) runs here, off the
// render thread (ADR-031). The main thread only renders and sends user input.
Comlink.expose(createSimWorkerTarget())
