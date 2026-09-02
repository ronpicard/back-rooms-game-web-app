import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Soft additive halo under each lit fluorescent panel. One merged mesh per chunk;
 * opacity tracks the panel material's emissive intensity every frame, so flicker,
 * monster strobe, and the post-key global blackout all carry through for free.
 */

export const CEILING_GLOW_MAX_OPACITY = 0.3;
export const CEILING_GLOW_COLOR = "#fff3d8";

/** Halo quad edge length as a multiple of the fixture panel size. */
const GLOW_SIZE_FACTOR = 1.55;

export type CeilingLightGlowRec = {
  glowMat: THREE.MeshBasicMaterial;
  sourceMat: THREE.MeshStandardMaterial;
  baselineEmissive: number;
};

export function glowOpacityForEmissive(
  emissiveIntensity: number,
  baselineEmissive: number,
  maxOpacity = CEILING_GLOW_MAX_OPACITY,
): number {
  if (!(baselineEmissive > 0)) return 0;
  const t = Math.min(1, Math.max(0, emissiveIntensity / baselineEmissive));
  return t * maxOpacity;
}

let sharedGlowTexture: THREE.DataTexture | null = null;

/** Shared radial-falloff sprite (DataTexture, so it also builds in DOM-less tests). */
export function getCeilingGlowTexture(): THREE.DataTexture {
  if (sharedGlowTexture) return sharedGlowTexture;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const half = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - half) / half;
      const dy = (y - half) / half;
      const r = Math.min(1, Math.hypot(dx, dy));
      /* Quadratic falloff to black; additive blending makes black a no-op. */
      const f = (1 - r) * (1 - r);
      const v = Math.round(f * 255);
      const i = (y * size + x) * 4;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  sharedGlowTexture = tex;
  return tex;
}

export function appendCeilingLightGlow(
  group: THREE.Group,
  centers: readonly { px: number; pz: number }[],
  panelSize: number,
  y: number,
  sourceMat: THREE.MeshStandardMaterial,
  baselineEmissive: number,
): void {
  const glowSize = panelSize * GLOW_SIZE_FACTOR;
  const geoms: THREE.BufferGeometry[] = [];
  for (const c of centers) {
    const g = new THREE.PlaneGeometry(glowSize, glowSize);
    g.rotateX(Math.PI / 2);
    g.translate(c.px, y, c.pz);
    geoms.push(g);
  }
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();

  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(CEILING_GLOW_COLOR),
    map: getCeilingGlowTexture(),
    transparent: true,
    opacity: glowOpacityForEmissive(baselineEmissive, baselineEmissive),
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    /* Fog would additively tint distant halos toward the fog color — wrong for glows. */
    fog: false,
  });

  const mesh = new THREE.Mesh(merged ?? new THREE.BufferGeometry(), glowMat);
  mesh.renderOrder = 2;
  group.add(mesh);

  const disposal = (group.userData.disposeMaterials ?? []) as THREE.Material[];
  disposal.push(glowMat);
  group.userData.disposeMaterials = disposal;

  group.userData.ceilingLightGlow = {
    glowMat,
    sourceMat,
    baselineEmissive,
  } satisfies CeilingLightGlowRec;
}

/** Per-frame: match the halo to whatever the fixture animation did to the panel. */
export function syncCeilingLightGlow(group: THREE.Group): void {
  const rec = group.userData.ceilingLightGlow as CeilingLightGlowRec | undefined;
  if (!rec) return;
  const opacity = glowOpacityForEmissive(
    rec.sourceMat.emissiveIntensity,
    rec.baselineEmissive,
  );
  rec.glowMat.opacity = opacity;
  rec.glowMat.visible = opacity > 0.01;
}
