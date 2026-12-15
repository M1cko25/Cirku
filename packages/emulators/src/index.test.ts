import { expect, it } from 'vitest'
import { isSupportedMcu } from './index'

it('knows which MCUs are supported', () => {
  expect(isSupportedMcu('atmega328p')).toBe(true)
  expect(isSupportedMcu('esp32')).toBe(false)
})
