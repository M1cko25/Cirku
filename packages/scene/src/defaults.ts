/** Scene conventions: 1 unit = 1 metre (ADR-006), Y up. */
export const SCENE_DEFAULTS = {
  cameraPosition: [0.35, 0.3, 0.35] as [number, number, number],
  cameraTarget: [0, 0, 0] as [number, number, number],
  gridSizeM: 1,
  gridDivisions: 20,
  background: '#14161a',
} as const
