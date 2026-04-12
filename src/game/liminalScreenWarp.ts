/**
 * Full-screen UV warp after the main scene (PSX / “swimming walls” style).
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

      gl_FragColor = texture2D(tDiffuse, suv);
    }
  `,
};
