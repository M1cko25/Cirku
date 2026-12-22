import type { PartManifest } from './types'

export {
  isValidPartPin,
  resolveBreadboardHoleNet,
  type BreadboardConnectivity,
  type BreadboardRailConnectivity,
  type InternalGroupsConnectivity,
  type PartConnectivity,
  type PartManifest,
  type PartPin,
} from './types'

const manifests = import.meta.glob<PartManifest>('./*/*/part.json', {
  eager: true,
  import: 'default',
})

const thumbnails = import.meta.glob<string>('./*/*/thumbnail.png', {
  eager: true,
  import: 'default',
})

const models = import.meta.glob<string>('./*/*/model.glb', {
  eager: true,
  query: '?url',
  import: 'default',
})

const catalogEntries: [string, PartManifest][] = []
const thumbnailEntries: [string, string][] = []
const modelEntries: [string, string][] = []

for (const [manifestPath, manifest] of Object.entries(manifests)) {
  catalogEntries.push([manifest.id, manifest])
  const thumbPath = manifestPath.replace(/part\.json$/, 'thumbnail.png')
  const thumbUrl = thumbnails[thumbPath]
  if (thumbUrl) {
    thumbnailEntries.push([manifest.id, thumbUrl])
  }
  const modelPath = manifestPath.replace(/part\.json$/, 'model.glb')
  const modelUrl = models[modelPath]
  if (modelUrl) {
    modelEntries.push([manifest.id, modelUrl])
  }
}

/** Every part.json in the library, keyed by part id. */
export const partCatalog: ReadonlyMap<string, PartManifest> = new Map(catalogEntries)

/** Resolved thumbnail asset URLs for every part in the library, keyed by part id. */
export const partThumbnails: ReadonlyMap<string, string> = new Map(thumbnailEntries)

/** Resolved GLB model asset URLs for every part in the library, keyed by part id. */
export const partModels: ReadonlyMap<string, string> = new Map(modelEntries)

export function getPartThumbnail(partId: string): string | undefined {
  return partThumbnails.get(partId)
}

export function getPartModelUrl(partId: string): string | undefined {
  return partModels.get(partId)
}

export {
  getLedColorSwatch,
  getPropertyMeta,
  humanizePropertyKey,
  LED_COLOR_SWATCHES,
  PROPERTY_META,
  READ_ONLY_PROPERTY_KEYS,
  type BooleanPropertyMeta,
  type ChoiceOption,
  type ChoicePropertyMeta,
  type ColorPropertyMeta,
  type LedColorName,
  type LedColorSwatch,
  type NumberPropertyMeta,
  type PropertyKind,
  type PropertyMeta,
  type ReadOnlyPropertyMeta,
} from './propertyMeta'
export {
  formatRfidUid,
  freeRfidUid,
  parseRfidUid,
  RFID_CARD_PART_IDS,
  RFID_READER_PART_ID,
} from './rfidUid'
export {
  breadboardConnectivitySchema,
  breadboardRailConnectivitySchema,
  computeForwardVector,
  DEFAULT_ENVIRONMENT_SAMPLE,
  EMPTY_WORLD_CONTEXT,
  getManifestModelPath,
  getManifestSymbolPath,
  internalGroupsConnectivitySchema,
  PART_CATEGORIES,
  PART_FIDELITIES,
  PART_PIN_DIRECTIONS,
  PART_PIN_TYPES,
  PartBehaviourRegistry,
  partCategorySchema,
  partConnectivitySchema,
  partFidelitySchema,
  partManifestSchema,
  partModel3dMetaSchema,
  partModelFieldSchema,
  partPinDirectionSchema,
  partPinSchema,
  partPinTypeSchema,
  partSymbol2dMetaSchema,
  partSymbolFieldSchema,
  resolvePartPropertiesMeta,
  validatePartManifest,
  type BehaviourPinDriverMode,
  type BehaviourRng,
  type BuzzerVisualState,
  type DigitalEdgeEvent,
  type DynamicPinBridge,
  type EnvironmentSample,
  type I2cTransaction,
  type LedVisualState,
  type LogicPinReading,
  type LogicVisualState,
  type NeoPixelVisualState,
  type LcdVisualState,
  type MotorVisualState,
  type MotorShieldVisualState,
  type RelayBankVisualState,
  type OledVisualState,
  type PinResistiveDrive,
  type Seg7VisualState,
  type SolenoidVisualState,
  type TransistorVisualState,
  type PartBehaviourInputs,
  type PartBehaviourInstance,
  type PartBehaviourModule,
  type PartBehaviourOutputs,
  type PartCategory,
  type PartFidelity,
  type PartInitContext,
  type PartManifestValidationResult,
  type PartModel3dMeta,
  type PartPinDirection,
  type PartPinType,
  type PartSymbol2dMeta,
  type PartVisualState,
  type PinDriveOutput,
  type PinElectricalState,
  type PinLogicLevel,
  type RelayVisualState,
  type ScheduledPinPulse,
  type SensorVisualState,
  type ServoVisualState,
  type SimQuat,
  type SimVec3,
  type ValidatedPartManifest,
  type WorldContext,
  type WorldMotionSample,
  type WorldObstacleHit,
} from './sdk'
export {
  BEHAVIOUR_TEMPLATE_LABELS,
  BEHAVIOUR_TEMPLATE_PROPERTIES,
  BEHAVIOUR_TEMPLATES,
  createAliasBehaviour,
  createTemplateBehaviour,
  findTemplateOutputPin,
  type BehaviourTemplateId,
  buildDhtResponsePulses,
  BUILTIN_ACTUATOR_BEHAVIOURS,
  BUILTIN_PART_BEHAVIOURS,
  BUILTIN_SENSOR_BEHAVIOURS,
  buzzerBehaviour,
  computeLdrDividerVoltage,
  computeLdrResistanceOhm,
  computeSoilMoistureVoltage,
  computeSoilProbeResistanceOhm,
  countLitOledPixels,
  createDefaultBehaviourRegistry,
  decodeDht22Frame,
  dhtBehaviour,
  distanceToEchoPulseNs,
  echoPulseUsToDistanceM,
  encodeDht11Frame,
  encodeDht22Frame,
  encodeWs2812Edges,
  getOledPixel,
  HCSR04_BURST_DELAY_NS,
  ldrBehaviour,
  neoPixelBehaviour,
  oledSsd1306Behaviour,
  parseI2cAddress,
  pirBehaviour,
  pulseUsToServoAngleDeg,
  relayBehaviour,
  servoBehaviour,
  soilBehaviour,
  SPEED_OF_SOUND_MPS,
  ultrasonicBehaviour,
  WS2812_BIT_THRESHOLD_NS,
  WS2812_RESET_LATCH_NS,
  type NeoPixelColorOrder,
} from './behaviours'
