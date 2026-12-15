/** MCU families Cirku plans to emulate. avr8js comes first (Phase 2). */
export const SUPPORTED_MCUS = ['atmega328p', 'atmega2560'] as const
export type SupportedMcu = (typeof SUPPORTED_MCUS)[number]

export function isSupportedMcu(mcu: string): mcu is SupportedMcu {
  return (SUPPORTED_MCUS as readonly string[]).includes(mcu)
}
