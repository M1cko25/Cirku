import {
  ADCMuxInputType,
  ADCReference,
  adcConfig,
  portAConfig,
  portBConfig,
  portCConfig,
  portDConfig,
  portEConfig,
  portFConfig,
  portGConfig,
  portHConfig,
  portJConfig,
  portKConfig,
  portLConfig,
  timer0Config,
  timer1Config,
  timer2Config,
  twiConfig,
  usart0Config,
  type ADCConfig,
  type ADCMuxConfiguration,
  type AVRPortConfig,
  type AVRTimerConfig,
  type TWIConfig,
} from 'avr8js'

type USARTConfig = typeof usart0Config

export const SUPPORTED_MCUS = ['atmega328p', 'atmega2560'] as const
export type SupportedMcu = (typeof SUPPORTED_MCUS)[number]

export function isSupportedMcu(mcu: string): mcu is SupportedMcu {
  return (SUPPORTED_MCUS as readonly string[]).includes(mcu)
}

export type AvrPortName = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'J' | 'K' | 'L'

export interface AvrPinMapping {
  /** Canonical board pin id matching `part.json` (e.g. 'D13', 'A0'). */
  readonly pinId: string
  readonly port: AvrPortName
  readonly bit: number
}

export interface AvrTimerChannelMapping {
  readonly timerIndex: number
  readonly channel: 'A' | 'B' | 'C'
  readonly port: AvrPortName
  readonly bit: number
  readonly pinId: string
}

export interface AvrMcuProfile {
  readonly mcu: SupportedMcu
  /** Flash memory size in bytes. */
  readonly flashBytes: number
  /** Internal SRAM size in bytes (excluding the register/IO space). */
  readonly sramBytes: number
  /**
   * Bytes of register + I/O space before SRAM starts: 0x100 on the ATmega328P, 0x200 on the
   * ATmega2560 (extended I/O). SRAM ends at `ioBytes + sramBytes - 1` (RAMEND).
   */
  readonly ioBytes: number
  /** Default system clock frequency in Hz. */
  readonly defaultClockHz: number
  /** Nominal digital logic high voltage in volts. */
  readonly defaultLogicVoltage: number
  readonly ports: Readonly<Partial<Record<AvrPortName, AVRPortConfig>>>
  readonly timers: readonly AVRTimerConfig[]
  readonly timerChannels: readonly AvrTimerChannelMapping[]
  readonly usarts: readonly USARTConfig[]
  readonly adc: ADCConfig
  readonly twi: TWIConfig
  readonly pins: readonly AvrPinMapping[]
}

const ATMEGA328P_PINS: readonly AvrPinMapping[] = [
  { pinId: 'D0', port: 'D', bit: 0 },
  { pinId: 'D1', port: 'D', bit: 1 },
  { pinId: 'D2', port: 'D', bit: 2 },
  { pinId: 'D3', port: 'D', bit: 3 },
  { pinId: 'D4', port: 'D', bit: 4 },
  { pinId: 'D5', port: 'D', bit: 5 },
  { pinId: 'D6', port: 'D', bit: 6 },
  { pinId: 'D7', port: 'D', bit: 7 },
  { pinId: 'D8', port: 'B', bit: 0 },
  { pinId: 'D9', port: 'B', bit: 1 },
  { pinId: 'D10', port: 'B', bit: 2 },
  { pinId: 'D11', port: 'B', bit: 3 },
  { pinId: 'D12', port: 'B', bit: 4 },
  { pinId: 'D13', port: 'B', bit: 5 },
  { pinId: 'A0', port: 'C', bit: 0 },
  { pinId: 'A1', port: 'C', bit: 1 },
  { pinId: 'A2', port: 'C', bit: 2 },
  { pinId: 'A3', port: 'C', bit: 3 },
  { pinId: 'A4', port: 'C', bit: 4 },
  { pinId: 'A5', port: 'C', bit: 5 },
]

export const ATMEGA328P_PROFILE: AvrMcuProfile = {
  mcu: 'atmega328p',
  flashBytes: 32 * 1024,
  sramBytes: 2 * 1024,
  ioBytes: 0x100,
  defaultClockHz: 16_000_000,
  defaultLogicVoltage: 5,
  ports: {
    B: portBConfig,
    C: portCConfig,
    D: portDConfig,
  },
  timers: [timer0Config, timer1Config, timer2Config],
  timerChannels: [
    { timerIndex: 0, channel: 'A', port: 'D', bit: 6, pinId: 'D6' },
    { timerIndex: 0, channel: 'B', port: 'D', bit: 5, pinId: 'D5' },
    { timerIndex: 1, channel: 'A', port: 'B', bit: 1, pinId: 'D9' },
    { timerIndex: 1, channel: 'B', port: 'B', bit: 2, pinId: 'D10' },
    { timerIndex: 2, channel: 'A', port: 'B', bit: 3, pinId: 'D11' },
    { timerIndex: 2, channel: 'B', port: 'D', bit: 3, pinId: 'D3' },
  ],
  usarts: [usart0Config],
  adc: adcConfig,
  twi: twiConfig,
  pins: ATMEGA328P_PINS,
}

// --- ATmega2560 (Arduino Mega 2560) profile ---
// Interrupt vectors and register addresses per ATmega2560 datasheet (DS40002211A).
const megaPortB: AVRPortConfig = { PIN: 0x23, DDR: 0x24, PORT: 0x25, externalInterrupts: [] }
const megaPortC: AVRPortConfig = { PIN: 0x26, DDR: 0x27, PORT: 0x28, externalInterrupts: [] }
const megaPortD: AVRPortConfig = { PIN: 0x29, DDR: 0x2a, PORT: 0x2b, externalInterrupts: [] }

const megaTimer0Config: AVRTimerConfig = {
  ...timer0Config,
  compAInterrupt: 0x2a,
  compBInterrupt: 0x2c,
  ovfInterrupt: 0x2e,
  compPortA: megaPortB.PORT,
  compPinA: 7,
  compPortB: portGConfig.PORT,
  compPinB: 5,
  externalClockPort: megaPortD.PORT,
  externalClockPin: 7,
}

const megaTimer1Config: AVRTimerConfig = {
  ...timer1Config,
  captureInterrupt: 0x20,
  compAInterrupt: 0x22,
  compBInterrupt: 0x24,
  compCInterrupt: 0x26,
  ovfInterrupt: 0x28,
  OCRC: 0x8c,
  OCFC: 8,
  OCIEC: 8,
  compPortA: megaPortB.PORT,
  compPinA: 5,
  compPortB: megaPortB.PORT,
  compPinB: 6,
  compPortC: megaPortB.PORT,
  compPinC: 7,
  externalClockPort: megaPortD.PORT,
  externalClockPin: 6,
}

const megaTimer2Config: AVRTimerConfig = {
  ...timer2Config,
  compAInterrupt: 0x1a,
  compBInterrupt: 0x1c,
  ovfInterrupt: 0x1e,
  compPortA: megaPortB.PORT,
  compPinA: 4,
  compPortB: portHConfig.PORT,
  compPinB: 6,
}

const megaUsart0Config: USARTConfig = {
  ...usart0Config,
  rxCompleteInterrupt: 0x32,
  dataRegisterEmptyInterrupt: 0x34,
  txCompleteInterrupt: 0x36,
}

const megaAdcChannels: ADCMuxConfiguration = {
  0: { type: ADCMuxInputType.SingleEnded, channel: 0 },
  1: { type: ADCMuxInputType.SingleEnded, channel: 1 },
  2: { type: ADCMuxInputType.SingleEnded, channel: 2 },
  3: { type: ADCMuxInputType.SingleEnded, channel: 3 },
  4: { type: ADCMuxInputType.SingleEnded, channel: 4 },
  5: { type: ADCMuxInputType.SingleEnded, channel: 5 },
  6: { type: ADCMuxInputType.SingleEnded, channel: 6 },
  7: { type: ADCMuxInputType.SingleEnded, channel: 7 },
  30: { type: ADCMuxInputType.Constant, voltage: 1.1 },
  31: { type: ADCMuxInputType.Constant, voltage: 0 },
  32: { type: ADCMuxInputType.SingleEnded, channel: 8 },
  33: { type: ADCMuxInputType.SingleEnded, channel: 9 },
  34: { type: ADCMuxInputType.SingleEnded, channel: 10 },
  35: { type: ADCMuxInputType.SingleEnded, channel: 11 },
  36: { type: ADCMuxInputType.SingleEnded, channel: 12 },
  37: { type: ADCMuxInputType.SingleEnded, channel: 13 },
  38: { type: ADCMuxInputType.SingleEnded, channel: 14 },
  39: { type: ADCMuxInputType.SingleEnded, channel: 15 },
}

const megaAdcConfig: ADCConfig = {
  ...adcConfig,
  adcInterrupt: 0x3a,
  numChannels: 16,
  muxInputMask: 0x3f,
  muxChannels: megaAdcChannels,
  adcReferences: [
    ADCReference.AREF,
    ADCReference.AVCC,
    ADCReference.Internal1V1,
    ADCReference.Internal2V56,
  ],
}

const megaTwiConfig: TWIConfig = {
  ...twiConfig,
  twiInterrupt: 0x4e,
}

const ATMEGA2560_PINS: readonly AvrPinMapping[] = [
  { pinId: 'D0', port: 'E', bit: 0 },
  { pinId: 'D1', port: 'E', bit: 1 },
  { pinId: 'D2', port: 'E', bit: 4 },
  { pinId: 'D3', port: 'E', bit: 5 },
  { pinId: 'D4', port: 'G', bit: 5 },
  { pinId: 'D5', port: 'E', bit: 3 },
  { pinId: 'D6', port: 'H', bit: 3 },
  { pinId: 'D7', port: 'H', bit: 4 },
  { pinId: 'D8', port: 'H', bit: 5 },
  { pinId: 'D9', port: 'H', bit: 6 },
  { pinId: 'D10', port: 'B', bit: 4 },
  { pinId: 'D11', port: 'B', bit: 5 },
  { pinId: 'D12', port: 'B', bit: 6 },
  { pinId: 'D13', port: 'B', bit: 7 },
  { pinId: 'D14', port: 'J', bit: 1 },
  { pinId: 'D15', port: 'J', bit: 0 },
  { pinId: 'D16', port: 'H', bit: 1 },
  { pinId: 'D17', port: 'H', bit: 0 },
  { pinId: 'D18', port: 'D', bit: 3 },
  { pinId: 'D19', port: 'D', bit: 2 },
  { pinId: 'D20', port: 'D', bit: 1 },
  { pinId: 'D21', port: 'D', bit: 0 },
  { pinId: 'D22', port: 'A', bit: 0 },
  { pinId: 'D23', port: 'A', bit: 1 },
  { pinId: 'D24', port: 'A', bit: 2 },
  { pinId: 'D25', port: 'A', bit: 3 },
  { pinId: 'D26', port: 'A', bit: 4 },
  { pinId: 'D27', port: 'A', bit: 5 },
  { pinId: 'D28', port: 'A', bit: 6 },
  { pinId: 'D29', port: 'A', bit: 7 },
  { pinId: 'D30', port: 'C', bit: 7 },
  { pinId: 'D31', port: 'C', bit: 6 },
  { pinId: 'D32', port: 'C', bit: 5 },
  { pinId: 'D33', port: 'C', bit: 4 },
  { pinId: 'D34', port: 'C', bit: 3 },
  { pinId: 'D35', port: 'C', bit: 2 },
  { pinId: 'D36', port: 'C', bit: 1 },
  { pinId: 'D37', port: 'C', bit: 0 },
  { pinId: 'D38', port: 'D', bit: 7 },
  { pinId: 'D39', port: 'G', bit: 2 },
  { pinId: 'D40', port: 'G', bit: 1 },
  { pinId: 'D41', port: 'G', bit: 0 },
  { pinId: 'D42', port: 'L', bit: 7 },
  { pinId: 'D43', port: 'L', bit: 6 },
  { pinId: 'D44', port: 'L', bit: 5 },
  { pinId: 'D45', port: 'L', bit: 4 },
  { pinId: 'D46', port: 'L', bit: 3 },
  { pinId: 'D47', port: 'L', bit: 2 },
  { pinId: 'D48', port: 'L', bit: 1 },
  { pinId: 'D49', port: 'L', bit: 0 },
  { pinId: 'D50', port: 'B', bit: 3 },
  { pinId: 'D51', port: 'B', bit: 2 },
  { pinId: 'D52', port: 'B', bit: 1 },
  { pinId: 'D53', port: 'B', bit: 0 },
  { pinId: 'A0', port: 'F', bit: 0 },
  { pinId: 'A1', port: 'F', bit: 1 },
  { pinId: 'A2', port: 'F', bit: 2 },
  { pinId: 'A3', port: 'F', bit: 3 },
  { pinId: 'A4', port: 'F', bit: 4 },
  { pinId: 'A5', port: 'F', bit: 5 },
  { pinId: 'A6', port: 'F', bit: 6 },
  { pinId: 'A7', port: 'F', bit: 7 },
  { pinId: 'A8', port: 'K', bit: 0 },
  { pinId: 'A9', port: 'K', bit: 1 },
  { pinId: 'A10', port: 'K', bit: 2 },
  { pinId: 'A11', port: 'K', bit: 3 },
  { pinId: 'A12', port: 'K', bit: 4 },
  { pinId: 'A13', port: 'K', bit: 5 },
  { pinId: 'A14', port: 'K', bit: 6 },
  { pinId: 'A15', port: 'K', bit: 7 },
]

export const ATMEGA2560_PROFILE: AvrMcuProfile = {
  mcu: 'atmega2560',
  flashBytes: 256 * 1024,
  sramBytes: 8 * 1024,
  ioBytes: 0x200,
  defaultClockHz: 16_000_000,
  defaultLogicVoltage: 5,
  ports: {
    A: portAConfig,
    B: megaPortB,
    C: megaPortC,
    D: megaPortD,
    E: portEConfig,
    F: portFConfig,
    G: portGConfig,
    H: portHConfig,
    J: portJConfig,
    K: portKConfig,
    L: portLConfig,
  },
  timers: [megaTimer0Config, megaTimer1Config, megaTimer2Config],
  timerChannels: [
    { timerIndex: 0, channel: 'A', port: 'B', bit: 7, pinId: 'D13' },
    { timerIndex: 0, channel: 'B', port: 'G', bit: 5, pinId: 'D4' },
    { timerIndex: 1, channel: 'A', port: 'B', bit: 5, pinId: 'D11' },
    { timerIndex: 1, channel: 'B', port: 'B', bit: 6, pinId: 'D12' },
    { timerIndex: 1, channel: 'C', port: 'B', bit: 7, pinId: 'D13' },
    { timerIndex: 2, channel: 'A', port: 'B', bit: 4, pinId: 'D10' },
    { timerIndex: 2, channel: 'B', port: 'H', bit: 6, pinId: 'D9' },
  ],
  usarts: [megaUsart0Config],
  adc: megaAdcConfig,
  twi: megaTwiConfig,
  pins: ATMEGA2560_PINS,
}

export const AVR_MCU_PROFILES: Readonly<Record<SupportedMcu, AvrMcuProfile>> = {
  atmega328p: ATMEGA328P_PROFILE,
  atmega2560: ATMEGA2560_PROFILE,
}

export function getAvrMcuProfile(mcu: SupportedMcu): AvrMcuProfile {
  return AVR_MCU_PROFILES[mcu]
}
