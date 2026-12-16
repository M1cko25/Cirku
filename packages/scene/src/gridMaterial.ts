import { Color, DoubleSide, ShaderMaterial } from 'three'
import { SCENE_DEFAULTS } from './defaults'

/**
 * Anti-aliased metric grid floor (1 cm minor cells, 10 cm major lines) fading out with distance.
 * Uses screen-space derivatives (fwidth) for crisp lines at any zoom level.
 */
export function createMetricGridMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uCellSize: { value: SCENE_DEFAULTS.gridCellM },
      uMajorSize: { value: SCENE_DEFAULTS.gridMajorM },
      uMinorColor: { value: new Color('#dce0e7') },
      uMajorColor: { value: new Color('#cdd2dc') },
      uAxisColor: { value: new Color('#bec4d0') },
      uFadeStart: { value: 0.45 },
      uFadeEnd: { value: 1.85 },
      /** 0 hides the 1 cm minor lines (Low graphics). */
      uMinorStrength: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPosition.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uCellSize;
      uniform float uMajorSize;
      uniform vec3 uMinorColor;
      uniform vec3 uMajorColor;
      uniform vec3 uAxisColor;
      uniform float uFadeStart;
      uniform float uFadeEnd;
      uniform float uMinorStrength;

      varying vec3 vWorldPos;

      float gridLine(vec2 coord, float stepSize, float widthPx) {
        vec2 p = coord / stepSize;
        vec2 derivative = fwidth(p);
        vec2 grid = abs(fract(p - 0.5) - 0.5) / max(derivative, vec2(1e-5));
        float line = min(grid.x, grid.y);
        return 1.0 - min(line / widthPx, 1.0);
      }

      void main() {
        float minor = gridLine(vWorldPos.xz, uCellSize, 1.0);
        float major = gridLine(vWorldPos.xz, uMajorSize, 1.25);

        vec2 axisDeriv = max(fwidth(vWorldPos.xz), vec2(1e-5));
        float axisX = 1.0 - min(abs(vWorldPos.z) / (axisDeriv.y * 1.4), 1.0);
        float axisZ = 1.0 - min(abs(vWorldPos.x) / (axisDeriv.x * 1.4), 1.0);
        float axis = max(axisX, axisZ);

        float dist = length(vWorldPos.xz);
        float fade = 1.0 - smoothstep(uFadeStart, uFadeEnd, dist);
        // Hide minor 1 cm grid gently when zoomed far out to prevent moire
        float minorFade = 1.0 - smoothstep(0.35, 1.15, dist);

        float alphaMinor = minor * 0.55 * minorFade * uMinorStrength;
        float alphaMajor = major * 0.82;
        float alphaAxis = axis * 0.9;

        float alpha = max(max(alphaMinor, alphaMajor), alphaAxis) * fade;
        if (alpha < 0.005) discard;

        vec3 color = uMinorColor;
        color = mix(color, uMajorColor, clamp(major, 0.0, 1.0));
        color = mix(color, uAxisColor, clamp(axis, 0.0, 1.0));

        gl_FragColor = vec4(color, alpha);
      }
    `,
  })
}
