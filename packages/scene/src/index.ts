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
  type ViewportPlacingSpec,
  type ViewportToolMode,
} from './camera'
export {
  clampAboveFloor,
  estimateStandInSize,
  GHOST_ROTATE_STEP_RAD,
  ghostPoseToTransform,
  pickSurfaceHit,
  ROTATE_SNAP_RAD,
  rotateYawStep,
  snapAngle,
  snapPlacementPosition,
  snapPosition3D,
  snapValue,
  transformsEqual,
  UPWARD_SURFACE_MIN_NORMAL_Y,
  yawToQuaternion,
  type PartTransform,
  type Quat,
  type SurfaceHitCandidate,
} from './placementMath'
export {
  clearModelCache,
  loadPartModel,
  type CachedPartModel,
  type ModelBounds,
} from './modelCache'
export { default as CirkuViewport } from './CirkuViewport.vue'
export { default as CirkuTestScene } from './CirkuTestScene.vue'
