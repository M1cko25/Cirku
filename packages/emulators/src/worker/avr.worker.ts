import * as Comlink from 'comlink'
import { createAvrWorkerTarget } from './avrWorkerApi'

Comlink.expose(createAvrWorkerTarget())
