import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  CEILING_GLOW_MAX_OPACITY,
  appendCeilingLightGlow,
  getCeilingGlowTexture,
  glowOpacityForEmissive,
  syncCeilingLightGlow,
  type CeilingLightGlowRec,
} from "./ceilingLightGlow";

function buildGlowGroup(baseline = 1.75): {
  group: THREE.Group;
  sourceMat: THREE.MeshStandardMaterial;
} {
  const group = new THREE.Group();
  const sourceMat = new THREE.MeshStandardMaterial();
  sourceMat.emissiveIntensity = baseline;
  appendCeilingLightGlow(
    group,
    [
      { px: 1, pz: 1 },
      { px: 3, pz: 3 },
    ],
    0.8,
    3.3,
    sourceMat,
    baseline,
  );
  return { group, sourceMat };
}

describe("glowOpacityForEmissive", () => {
  it("is at full strength at the baseline emissive", () => {
    expect(glowOpacityForEmissive(1.75, 1.75)).toBeCloseTo(
      CEILING_GLOW_MAX_OPACITY,
      6,
    );
  });

  it("goes to ~0 during blackout emissive levels", () => {
    expect(glowOpacityForEmissive(0.006, 1.75)).toBeLessThan(0.01);
    expect(glowOpacityForEmissive(0, 1.75)).toBe(0);
  });

  it("clamps above-baseline strobe spikes to the max opacity", () => {
    expect(glowOpacityForEmissive(2.05, 1.75)).toBe(CEILING_GLOW_MAX_OPACITY);
  });

  it("returns 0 for a non-positive baseline", () => {
    expect(glowOpacityForEmissive(1, 0)).toBe(0);
  });
});

describe("getCeilingGlowTexture", () => {
  it("returns a shared DataTexture with a center-bright radial falloff", () => {
    const tex = getCeilingGlowTexture();
    expect(tex).toBeInstanceOf(THREE.DataTexture);
    expect(getCeilingGlowTexture()).toBe(tex);
    const { data, width, height } = tex.image as {
      data: Uint8Array;
      width: number;
      height: number;
    };
    const at = (x: number, y: number): number => data[(y * width + x) * 4]!;
    const center = at(Math.floor(width / 2), Math.floor(height / 2));
    expect(center).toBeGreaterThan(200);
    expect(at(0, 0)).toBeLessThan(16);
    expect(at(width - 1, height - 1)).toBeLessThan(16);
  });
});

describe("appendCeilingLightGlow / syncCeilingLightGlow", () => {
  it("adds one glow mesh and records the source material", () => {
    const { group, sourceMat } = buildGlowGroup();
    const rec = group.userData.ceilingLightGlow as CeilingLightGlowRec;
    expect(rec.sourceMat).toBe(sourceMat);
    expect(rec.glowMat.transparent).toBe(true);
    expect(rec.glowMat.depthWrite).toBe(false);
    expect(rec.glowMat.blending).toBe(THREE.AdditiveBlending);
    const meshes = group.children.filter(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh,
    );
    expect(meshes.length).toBe(1);
    expect(meshes[0]!.material).toBe(rec.glowMat);
  });

  it("registers the glow material for chunk disposal", () => {
    const { group } = buildGlowGroup();
    const rec = group.userData.ceilingLightGlow as CeilingLightGlowRec;
    const disposal = group.userData.disposeMaterials as THREE.Material[];
    expect(disposal).toContain(rec.glowMat);
  });

  it("tracks the panel emissive: bright when lit, dark on blackout", () => {
    const { group, sourceMat } = buildGlowGroup();
    const rec = group.userData.ceilingLightGlow as CeilingLightGlowRec;

    syncCeilingLightGlow(group);
    expect(rec.glowMat.opacity).toBeCloseTo(CEILING_GLOW_MAX_OPACITY, 6);
    expect(rec.glowMat.visible).toBe(true);

    sourceMat.emissiveIntensity = 0.006;
    syncCeilingLightGlow(group);
    expect(rec.glowMat.opacity).toBeLessThan(0.01);
    expect(rec.glowMat.visible).toBe(false);
  });

  it("is a no-op on a group without glow records", () => {
    expect(() => syncCeilingLightGlow(new THREE.Group())).not.toThrow();
  });
});
