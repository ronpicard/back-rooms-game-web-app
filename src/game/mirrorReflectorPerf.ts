import * as THREE from "three";
import type { Reflector } from "three/examples/jsm/objects/Reflector.js";

/** After this many full frames, mirrors use staggered reflection updates. */
const MIRROR_WARMUP_PASSES = 2;
/** Update reflection every N frames per mirror (staggered) to cut mirror pass cost roughly N×. */
const MIRROR_UPDATE_INTERVAL = 2;
/** Skip reflection render when the mirror is farther than this (m); far mirrors show silver via shader. */
const MIRROR_MAX_DIST = 26;
const MIRROR_MAX_DIST_SQ = MIRROR_MAX_DIST * MIRROR_MAX_DIST;
/** Blend to silver starting slightly inside max dist so the transition is not a hard edge. */
const MIRROR_SILVER_START = MIRROR_MAX_DIST - 8;

let mirrorRenderGen = 0;
const scratchMirrorPos = new THREE.Vector3();

/** Call once per completed `renderer.render` so stagger timing advances. */
export function incrementMirrorRenderGen(): void {
  mirrorRenderGen++;
}

/**
 * Wraps Three.js Reflector `onBeforeRender` to reduce work: distance culling and
 * staggered updates so not every visible mirror repaints the scene every frame.
 */
export function wrapMirrorReflectorForPerf(
  reflector: Reflector,
  staggerSeed: number,
): void {
  const orig = reflector.onBeforeRender;
  if (!orig) return;

  const stagger = (staggerSeed >>> 0) % MIRROR_UPDATE_INTERVAL;

  reflector.onBeforeRender = function (
    renderer,
    scene,
    camera,
    geometry,
    material,
    group,
  ) {
    scratchMirrorPos.setFromMatrixPosition(reflector.matrixWorld);
    const distSq = scratchMirrorPos.distanceToSquared(camera.position);
    const d = Math.sqrt(distSq);
    const mat = material as THREE.ShaderMaterial;
    const silverU = mat.uniforms.uSilverMix;
    if (silverU) {
      silverU.value = THREE.MathUtils.smoothstep(
        d,
        MIRROR_SILVER_START,
        MIRROR_MAX_DIST + 0.75,
      );
    }

    if (distSq > MIRROR_MAX_DIST_SQ) {
      return;
    }

    const gen = mirrorRenderGen;
    if (
      gen >= MIRROR_WARMUP_PASSES &&
      (gen + stagger) % MIRROR_UPDATE_INTERVAL !== 0
    ) {
      return;
    }

    orig.call(
      reflector,
      renderer,
      scene,
      camera,
      geometry,
      material,
      group,
    );
  };
}
