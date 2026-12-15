export { SCENE_DEFAULTS } from './defaults'
export {
  easeOutCubic,
  getFocusPose,
  getHomePose,
  getPresetPose,
  lerpVec3,
  roundVec3,
  type SceneCameraPose,
  type SceneCameraPreset,
  type Vec3,
  type ViewportCameraRequest,
  type ViewportPartItem,
  type ViewportPinHighlight,
  type ViewportPlacingSpec,
  type ViewportToolMode,
} from './camera'
export {
  clampAboveFloor,
  estimateStandInSize,
  GHOST_ROTATE_STEP_RAD,
  ghostPoseToTransform,
  pickSurfaceHit,
  quaternionToYawDeg,
  ROTATE_SNAP_RAD,
  rotateYawStep,
  snapAngle,
  snapPlacementPosition,
  snapPosition3D,
  snapValue,
  transformsEqual,
  UPWARD_SURFACE_MIN_NORMAL_Y,
  yawDegToQuaternion,
  yawToQuaternion,
  type PartTransform,
  type Quat,
  type SurfaceHitCandidate,
} from './placementMath'
export {
  applyLedLensTint,
  LED_LENS_APPEARANCE,
  LED_LENS_MATERIAL_NAME,
  LED_LENS_MESH_NAME,
} from './partVisuals'
export {
  clearModelCache,
  loadPartModel,
  type CachedPartModel,
  type ModelBounds,
} from './modelCache'
export { default as CirkuViewport } from './CirkuViewport.vue'
export { default as CirkuTestScene } from './CirkuTestScene.vue'
