import { PartBehaviourRegistry, type PartBehaviourModule } from '../sdk'
import { buzzerBehaviour } from './buzzer'
import { dhtBehaviour } from './dht'
import { ldrBehaviour } from './ldr'
import { neoPixelBehaviour } from './neopixel'
import { oledSsd1306Behaviour } from './oled'
import { pirBehaviour } from './pir'
import { relayBehaviour } from './relay'
import { servoBehaviour } from './servo'
import { soilBehaviour } from './soil'
import { ultrasonicBehaviour } from './ultrasonic'

export { buzzerBehaviour } from './buzzer'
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
export {
  countLitOledPixels,
  getOledPixel,
  oledSsd1306Behaviour,
  parseI2cAddress,
} from './oled'
export { pirBehaviour } from './pir'
export { relayBehaviour } from './relay'
export { pulseUsToServoAngleDeg, servoBehaviour } from './servo'
export {
  computeSoilMoistureVoltage,
  computeSoilProbeResistanceOhm,
  soilBehaviour,
} from './soil'
export {
  distanceToEchoPulseNs,
  echoPulseUsToDistanceM,
  HCSR04_BURST_DELAY_NS,
  SPEED_OF_SOUND_MPS,
  ultrasonicBehaviour,
} from './ultrasonic'

export const BUILTIN_SENSOR_BEHAVIOURS: readonly PartBehaviourModule[] = [
  dhtBehaviour,
  ldrBehaviour,
  pirBehaviour,
  ultrasonicBehaviour,
  soilBehaviour,
]

export const BUILTIN_ACTUATOR_BEHAVIOURS: readonly PartBehaviourModule[] = [
  relayBehaviour,
  servoBehaviour,
  buzzerBehaviour,
  oledSsd1306Behaviour,
  neoPixelBehaviour,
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
