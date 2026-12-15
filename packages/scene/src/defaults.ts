/** Scene conventions: 1 unit = 1 metre (ADR-006), Y up. */
export const SCENE_DEFAULTS = {
  cameraPosition: [0.35, 0.3, 0.35] as [number, number, number],
  cameraTarget: [0, 0, 0] as [number, number, number],
  gridSizeM: 1,
  gridDivisions: 20,
  gridCellM: 0.01,
  gridMajorM: 0.1,
  gridPlaneSizeM: 6,
  cameraAnimationMs: 300,
  background: '#eceef1',
} as const
