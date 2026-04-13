import * as THREE from "three";
import { UniformsUtils } from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import type { BackroomsMaterials } from "./materials";
import type { ThoughtProbe } from "./thoughtOverlay";
import { HAZMAT_REFLECTION_LAYER } from "./hazmatReflection";
import { wrapMirrorReflectorForPerf } from "./mirrorReflectorPerf";
import {
  sampleAlongWallHang,
  wallsOrderedSparseFirst,
  type WallHangSlots,
} from "./wallHangPlacement";

const WALL_T = 0.14;

const reflectorShaderBase = Reflector as unknown as {
  ReflectorShader: { uniforms: { [uniform: string]: THREE.IUniform }; vertexShader: string };
};

/** Same reflector math as Three.js, plus distance-driven silver when reflection RT is stale. */
const wallMirrorReflectorShader = {
  name: "WallMirrorReflectorShader",
  uniforms: {
    ...UniformsUtils.clone(reflectorShaderBase.ReflectorShader.uniforms),
    uSilverMix: { value: 0 },
  },
  vertexShader: reflectorShaderBase.ReflectorShader.vertexShader,
  fragmentShader: /* glsl */ `
		uniform vec3 color;
		uniform sampler2D tDiffuse;
		uniform float uSilverMix;
		varying vec4 vUv;

		#include <logdepthbuf_pars_fragment>

		float blendOverlay( float base, float blend ) {
			return( base < 0.5 ? ( 2.0 * base * blend ) : ( 1.0 - 2.0 * ( 1.0 - base ) * ( 1.0 - blend ) ) );
		}

		vec3 blendOverlay( vec3 base, vec3 blend ) {
			return vec3( blendOverlay( base.r, blend.r ), blendOverlay( base.g, blend.g ), blendOverlay( base.b, blend.b ) );
		}

		void main() {
			#include <logdepthbuf_fragment>

			vec4 base = texture2DProj( tDiffuse, vUv );
			vec3 refl = blendOverlay( base.rgb, color );
			vec3 silver = vec3( 0.76, 0.78, 0.82 );
			vec3 outRgb = mix( refl, silver, clamp( uSilverMix, 0.0, 1.0 ) );
			gl_FragColor = vec4( outRgb, 1.0 );

			#include <tonemapping_fragment>
			#include <colorspace_fragment>
		}`,
};

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pushDisposeMaterial(group: THREE.Group, mat: THREE.Material): void {
  const list = (group.userData.disposeMaterials ?? []) as THREE.Material[];
  list.push(mat);
  group.userData.disposeMaterials = list;
}

type MirrorShape = "rect" | "oval" | "octagon";

function makeReflectorGeometry(
  shape: MirrorShape,
  rnd: () => number,
): {
  geometry: THREE.BufferGeometry;
  frameThickness: number;
  rectWH?: { w: number; h: number };
  circle?: { radius: number; segments: number };
} {
  if (shape === "rect") {
    const w = 0.72 + rnd() * 0.38;
    const h = 0.95 + rnd() * 0.42;
    return {
      geometry: new THREE.PlaneGeometry(w, h, 1, 1),
      frameThickness: 0.048,
      rectWH: { w, h },
    };
  }
  if (shape === "oval") {
    const r = 0.42 + rnd() * 0.12;
    return {
      geometry: new THREE.CircleGeometry(r, 56),
      frameThickness: 0.044,
      circle: { radius: r, segments: 56 },
    };
  }
  const r = 0.48 + rnd() * 0.1;
  return {
    geometry: new THREE.CircleGeometry(r, 8),
    frameThickness: 0.05,
    circle: { radius: r, segments: 8 },
  };
}

function addFrameAroundRect(
  parent: THREE.Group,
  w: number,
  h: number,
  depth: number,
  frameMat: THREE.Material,
  frameT: number,
): void {
  const overhang = frameT * 0.35;
  const outerW = w + overhang * 2;
  const top = new THREE.Mesh(
    new THREE.BoxGeometry(outerW, frameT, depth),
    frameMat,
  );
  top.position.set(0, h * 0.5 + frameT * 0.5, 0);
  const bot = top.clone();
  bot.position.y = -h * 0.5 - frameT * 0.5;
  const sideH = h + frameT * 2;
  const left = new THREE.Mesh(
    new THREE.BoxGeometry(frameT, sideH, depth),
    frameMat,
  );
  left.position.set(-w * 0.5 - frameT * 0.5, 0, 0);
  const right = left.clone();
  right.position.x = w * 0.5 + frameT * 0.5;
  parent.add(top, bot, left, right);
}

function addFrameAroundCircle(
  parent: THREE.Group,
  radius: number,
  depth: number,
  frameMat: THREE.Material,
  frameT: number,
  segments: number,
): void {
  const outerR = radius + frameT * 0.85;
  const midR = (radius + outerR) * 0.5;
  const arc = (2 * Math.PI) / segments;
  const segW = 2 * midR * Math.sin(arc / 2) + 0.02;
  for (let i = 0; i < segments; i++) {
    const a = i * arc + Math.PI / segments;
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(segW, frameT, depth),
      frameMat,
    );
    bar.position.set(Math.cos(a) * midR, Math.sin(a) * midR, 0);
    bar.rotation.z = a + Math.PI / 2;
    parent.add(bar);
  }
}

/**
 * Wall-mounted mirrors (rectangle, oval, octagon). Virtual camera also renders hazmat layer.
 */
export function appendWallMirrors(
  group: THREE.Group,
  _cx: number,
  _cz: number,
  mats: BackroomsMaterials,
  S: number,
  seed: number,
): void {
  const ox = _cx * S;
  const oz = _cz * S;
  const thoughtProbes = (group.userData.thoughtProbes ??= []) as ThoughtProbe[];
  const rnd = mulberry32(seed ^ 0x51a9beef);
  const inset = WALL_T + 0.024;

  /* Most sectors get 1–2 mirrors; sometimes 3. Rarely none when wall space is tight. */
  let count = 1;
  if (rnd() < 0.09) count = 0;
  else if (rnd() < 0.55) count = 2;
  if (count === 2 && rnd() < 0.22) count = 3;
  if (count === 0) return;

  const frameMat = mats.pictureFrame.clone();
  frameMat.color.multiplyScalar(0.92);
  pushDisposeMaterial(group, frameMat);

  const shapes: MirrorShape[] = ["rect", "oval", "octagon"];
  const wallHangSlots = (group.userData.wallHangSlots ??= {
    0: [],
    1: [],
    2: [],
    3: [],
  }) as WallHangSlots;

  for (let m = 0; m < count; m++) {
    const shape = shapes[Math.floor(rnd() * shapes.length)]!;
    const made = makeReflectorGeometry(shape, rnd);
    const { geometry, frameThickness } = made;
    const frameT = frameThickness;
    const frameDepth = frameT * 1.4;

    let sx = 1;
    let sy = 1;
    if (shape === "oval") {
      sx = 1.16 + rnd() * 0.12;
      sy = 0.76 + rnd() * 0.1;
    } else if (shape === "octagon") {
      sx = 0.86 + rnd() * 0.08;
      sy = 1.12 + rnd() * 0.12;
    }

    const halfSpanGlass =
      shape === "rect" && made.rectWH
        ? made.rectWH.w * sx * 0.5
        : made.circle!.radius * sx;
    const halfSpanAlong = halfSpanGlass + frameT * 1.25 + 0.05;

    const halfYMirror =
      shape === "rect" && made.rectWH
        ? made.rectWH.h * 0.5 + frameT * 1.4
        : made.circle!.radius * sy + frameT * 1.15;

    let wall = 0;
    let along = 0;
    let mirrorY = 1.62;
    let placed = false;
    for (let yTry = 0; yTry < 16 && !placed; yTry++) {
      mirrorY = 1.48 + rnd() * 0.38;
      const yLo = mirrorY - halfYMirror;
      const yHi = mirrorY + halfYMirror;
      for (const w of wallsOrderedSparseFirst(rnd, wallHangSlots)) {
        const u = sampleAlongWallHang(
          rnd,
          S,
          w,
          halfSpanAlong,
          wallHangSlots,
          yLo,
          yHi,
        );
        if (u !== null) {
          wall = w;
          along = u;
          wallHangSlots[wall]!.push({
            at: along,
            halfSpan: halfSpanAlong,
            yLo,
            yHi,
          });
          placed = true;
          break;
        }
      }
    }
    if (!placed) continue;

    const glassTint = new THREE.Color("#b8c4cc");
    const reflector = new Reflector(geometry, {
      color: glassTint,
      textureWidth: 256,
      textureHeight: 256,
      clipBias: 0.003,
      multisample: 0,
      shader: wallMirrorReflectorShader,
    });
    reflector.name = `wallMirror:${shape}`;
    reflector.layers.enable(0);
    reflector.camera.layers.enable(0);
    reflector.camera.layers.enable(HAZMAT_REFLECTION_LAYER);
    wrapMirrorReflectorForPerf(reflector, (seed ^ (m + 1) * 0x85ebca6b) >>> 0);

    const frameRoot = new THREE.Group();
    if (shape === "rect" && made.rectWH) {
      const { w, h } = made.rectWH;
      addFrameAroundRect(frameRoot, w, h, frameDepth, frameMat, frameT);
    } else if (made.circle) {
      const { radius, segments } = made.circle;
      addFrameAroundCircle(
        frameRoot,
        radius,
        frameDepth,
        frameMat,
        frameT,
        segments,
      );
    }

    const inner = new THREE.Group();
    inner.add(frameRoot);
    inner.add(reflector);

    if (shape === "oval") {
      inner.scale.set(sx, sy, 1);
    } else if (shape === "octagon") {
      inner.scale.set(sx, sy, 1);
    }

    const root = new THREE.Group();
    root.position.y = mirrorY;

    const off = frameT * 0.5 + 0.018;
    if (wall === 0) {
      root.position.set(inset + frameT * 0.5, mirrorY, along);
      inner.position.set(off, 0, 0);
      inner.rotation.y = Math.PI / 2;
    } else if (wall === 1) {
      root.position.set(S - inset - frameT * 0.5, mirrorY, along);
      inner.position.set(-off, 0, 0);
      inner.rotation.y = -Math.PI / 2;
    } else if (wall === 2) {
      root.position.set(along, mirrorY, inset + frameT * 0.5);
      inner.position.set(0, 0, off);
      inner.rotation.y = 0;
    } else {
      root.position.set(along, mirrorY, S - inset - frameT * 0.5);
      inner.position.set(0, 0, -off);
      inner.rotation.y = Math.PI;
    }

    root.add(inner);
    group.add(root);

    thoughtProbes.push({
      kind: "mirror",
      seed: (seed ^ (m + 1) * 0x27d4eb2d) >>> 0,
      x: ox + root.position.x,
      y: root.position.y,
      z: oz + root.position.z,
    });
  }
}
