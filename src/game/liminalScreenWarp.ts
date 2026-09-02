/**
 * Full-screen UV warp after the main scene (PSX / “swimming walls” style),
 * plus a subtle film grain and vignette for the fluorescent-horror mood.
 * Applied via EffectComposer + ShaderPass — affects the actual WebGL output.
 */
export const LiminalWarpShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    /** 0 = off (e.g. prefers-reduced-motion), 1 = full strength */
    uAmp: { value: 1 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uAmp;

    varying vec2 vUv;

    void main() {
      float t = uTime;
      vec2 uv = vUv;

      /* Low spatial frequency — smooth drift */
      vec2 o = vec2(0.0);
      o.x += sin(uv.y * 12.5 + t * 2.05) * 0.00168;
      o.x += sin(uv.y * 6.0 - t * 0.92) * 0.0013;
      o.y += sin(uv.x * 11.0 + t * 1.48) * 0.00148;
      o.y += sin(uv.x * 5.5 - t * 0.72) * 0.0011;

      o *= uAmp;

      vec2 suv = uv + o;
      suv.x = clamp(suv.x, 0.001, 0.999);
      suv.y = clamp(suv.y, 0.001, 0.999);

      vec4 col = texture2D(tDiffuse, suv);

      /* Film grain — frozen (not removed) under prefers-reduced-motion (uAmp = 0). */
      float gt = uTime * step(0.5, uAmp);
      vec2 gseed = vUv * 917.3 + vec2(fract(gt * 0.37) * 11.0, fract(gt * 1.31) * 7.0);
      float grain = fract(sin(dot(gseed, vec2(12.9898, 78.233))) * 43758.5453);
      col.rgb += (grain - 0.5) * 0.03;

      /* Vignette — darkened corners pull focus to the corridor ahead. */
      vec2 vd = vUv - 0.5;
      float vig = smoothstep(0.38, 1.0, dot(vd, vd) * 2.0);
      col.rgb *= 1.0 - vig * 0.32;

      gl_FragColor = col;
    }
  `,
};
