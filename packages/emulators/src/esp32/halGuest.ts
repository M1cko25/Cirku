import type { GuestInit } from '../guest/GuestEmulator'
import { GuestChannelClient } from '../guest/channel'

/** Placeholder until the ESP32 HAL runtime lands (step 5.2). */
export async function runHalGuest(init: GuestInit): Promise<void> {
  const client = new GuestChannelClient(init.sab)
  client.call({ op: 'ready' })
  client.post({ op: 'exit', code: 1, error: 'The ESP32 HAL runtime is not built yet.' })
  await Promise.resolve()
}
