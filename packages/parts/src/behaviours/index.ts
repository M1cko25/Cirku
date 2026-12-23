import { PartBehaviourRegistry, type PartBehaviourModule } from '../sdk'
import { buzzerBehaviour } from './buzzer'
import { dcMotorBehaviour } from './dcMotor'
import { dhtBehaviour } from './dht'
import { flameSensorBehaviour } from './fire'
import { mq135Behaviour, mq2Behaviour } from './gas'
import { HAT_BEHAVIOURS } from './hats'
import { irObstacleBehaviour } from './irObstacle'
import { irReceiverBehaviour } from './irReceiver'
import { lcd1602Behaviour, lcd1602I2cBehaviour } from './lcd1602'
import { l298nBehaviour } from './l298n'
import { ldrBehaviour } from './ldr'
import { neoPixelBehaviour } from './neopixel'
import { oledSsd1306Behaviour } from './oled'
import { pirBehaviour } from './pir'
import { relayBehaviour } from './relay'
import { rfidReaderBehaviour } from './rfid'
import { rgbLedBehaviour } from './rgbLed'
import { seg7OneDigitBehaviour } from './seg7'
import { servoBehaviour } from './servo'
import { SHIELD_BEHAVIOURS } from './shields'
import { soilBehaviour } from './soil'
import { solenoidBehaviour } from './solenoid'
import { tm1637Behaviour } from './tm1637'
import { bjtSwitchBehaviour, mosfetSwitchBehaviour } from './transistor'
import { ultrasonicBehaviour } from './ultrasonic'
import { WATER_SENSOR_BEHAVIOURS } from './water'

export { buzzerBehaviour } from './buzzer'
export {
  HAT_BEHAVIOURS,
  motorHatBehaviour,
  MOTOR_HAT_CHANNELS,
  Pca9685,
  RELAY_HAT_PINS,
  relayHatBehaviour,
  SENSE_ADDR,
  SENSE_STICK_BITS,
  senseFrameToRgb,
  senseHatBehaviour,
  senseImuState,
  tb6612State,
} from './hats'
export { dcMotorBehaviour, voltageAcross } from './dcMotor'
export { isSupplied, pinDrive, type PinDrive } from './electrical'
export { Hd44780, lcdGlyphRows, lcdRowsText } from './hd44780'
export { buildNecIrPulses, irReceiverBehaviour } from './irReceiver'
export { flameSensorBehaviour, flameSensorView, flameSignal } from './fire'
export { mq135Behaviour, mq135ResistanceOhm, mq135Voltage, mq2Behaviour } from './gas'
export { irObstacleBeam, irObstacleBehaviour, irObstacleRange } from './irObstacle'
export {
  formatRfidUid,
  parseRfidUid,
  RFID_CARD_PART_IDS,
  RFID_READER_PART_ID,
} from '../rfidUid'
export {
  Mfrc522,
  MifareClassicCard,
  rfidCrc16,
  RfidField,
  rfidReaderBehaviour,
} from './rfid'
export { l298nBehaviour } from './l298n'
export { lcd1602Behaviour, lcd1602I2cBehaviour } from './lcd1602'
export { rgbLedBehaviour } from './rgbLed'
export { SEG7_SEGMENT_PINS, seg7OneDigitBehaviour } from './seg7'
export { solenoidBehaviour } from './solenoid'
export { Tm1637Decoder, tm1637Behaviour, type Tm1637State } from './tm1637'
export {
  bjtSwitchBehaviour,
  mosfetSwitchBehaviour,
  TRANSISTOR_PINS,
  transistorConducts,
} from './transistor'
export {
  buildDhtResponsePulses,
  decodeDht22Frame,
  dhtBehaviour,
  encodeDht11Frame,
  encodeDht22Frame,
} from './dht'
export { computeLdrDividerVoltage, computeLdrResistanceOhm, ldrBehaviour } from './ldr'
export {
  encodeWs2812Edges,
  neoPixelBehaviour,
  WS2812_BIT_THRESHOLD_NS,
  WS2812_RESET_LATCH_NS,
  type NeoPixelColorOrder,
} from './neopixel'
export { countLitOledPixels, getOledPixel, oledSsd1306Behaviour, parseI2cAddress } from './oled'
export { pirBehaviour } from './pir'
export { relayBehaviour } from './relay'
export {
  DEFAULT_LADDER_OHM,
  keyLadderVoltage,
  lcdKeypadShieldBehaviour,
  MOTOR_SHIELD_BITS,
  MOTOR_SHIELD_PWM,
  motorShieldBehaviour,
  MotorShield595,
  RELAY_SHIELD_PINS,
  relayShieldBehaviour,
  SHIELD_BEHAVIOURS,
} from './shields'
export { pulseUsToServoAngleDeg, servoBehaviour } from './servo'
export {
  computeSoilMoistureVoltage,
  computeSoilProbeResistanceOhm,
  soilBehaviour,
  soilSensePosition,
} from './soil'
export {
  salinityVoltage,
  saltToEcMsCm,
  turbidityVoltage,
  WATER_SENSOR_BEHAVIOURS,
  waterLevelVoltage,
} from './water'
export {
  distanceToEchoPulseNs,
  echoPulseUsToDistanceM,
  HCSR04_BURST_DELAY_NS,
  SPEED_OF_SOUND_MPS,
  ultrasonicBehaviour,
} from './ultrasonic'

export const BUILTIN_SENSOR_BEHAVIOURS: readonly PartBehaviourModule[] = [
  dhtBehaviour,
  irReceiverBehaviour,
  ldrBehaviour,
  pirBehaviour,
  ultrasonicBehaviour,
  soilBehaviour,
  mq135Behaviour,
  mq2Behaviour,
  flameSensorBehaviour,
  irObstacleBehaviour,
  rfidReaderBehaviour,
  ...WATER_SENSOR_BEHAVIOURS,
]

export const BUILTIN_ACTUATOR_BEHAVIOURS: readonly PartBehaviourModule[] = [
  relayBehaviour,
  servoBehaviour,
  buzzerBehaviour,
  oledSsd1306Behaviour,
  neoPixelBehaviour,
  seg7OneDigitBehaviour,
  tm1637Behaviour,
  lcd1602Behaviour,
  lcd1602I2cBehaviour,
  solenoidBehaviour,
  dcMotorBehaviour,
  bjtSwitchBehaviour,
  mosfetSwitchBehaviour,
  l298nBehaviour,
  rgbLedBehaviour,
  ...SHIELD_BEHAVIOURS,
  ...HAT_BEHAVIOURS,
]

export const BUILTIN_PART_BEHAVIOURS: readonly PartBehaviourModule[] = [
  ...BUILTIN_SENSOR_BEHAVIOURS,
  ...BUILTIN_ACTUATOR_BEHAVIOURS,
]

export function createDefaultBehaviourRegistry(): PartBehaviourRegistry {
  const registry = new PartBehaviourRegistry()
  for (const mod of BUILTIN_PART_BEHAVIOURS) {
    registry.register(mod)
  }
  return registry
}
export {
  BEHAVIOUR_TEMPLATE_LABELS,
  BEHAVIOUR_TEMPLATE_PROPERTIES,
  BEHAVIOUR_TEMPLATES,
  createAliasBehaviour,
  createTemplateBehaviour,
  findTemplateOutputPin,
  type BehaviourTemplateId,
} from './templates'
