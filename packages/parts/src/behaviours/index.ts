import { PartBehaviourRegistry, type PartBehaviourModule } from '../sdk'
import { dhtBehaviour } from './dht'
import { ldrBehaviour } from './ldr'
import { pirBehaviour } from './pir'
import { soilBehaviour } from './soil'
import { ultrasonicBehaviour } from './ultrasonic'

export {
  buildDhtResponsePulses,
  decodeDht22Frame,
  dhtBehaviour,
  encodeDht11Frame,
  encodeDht22Frame,
} from './dht'
export { computeLdrDividerVoltage, computeLdrResistanceOhm, ldrBehaviour } from './ldr'
export { pirBehaviour } from './pir'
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

export function createDefaultBehaviourRegistry(): PartBehaviourRegistry {
  const registry = new PartBehaviourRegistry()
  for (const mod of BUILTIN_SENSOR_BEHAVIOURS) {
    registry.register(mod)
  }
  return registry
}
