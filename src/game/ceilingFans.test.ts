import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { BackroomsMaterials } from "./materials";
import { CHUNK_SIZE, WALL_HEIGHT } from "./chunkBuilder";
import {
  appendCeilingFans,
  updateCeilingFanAnimations,
  type CeilingFanSpinner,
} from "./ceilingFans";

const mats = {
  furniturePlastic: new THREE.MeshStandardMaterial(),
  furnitureMetal: new THREE.MeshStandardMaterial(),
} as unknown as BackroomsMaterials;

function buildFanChunk(cx: number, cz: number): THREE.Group {
  const group = new THREE.Group();
  appendCeilingFans(group, cx, cz, mats, CHUNK_SIZE);
  return group;
}

/** Fan count is a per-chunk deterministic roll; scan until we find a chunk with fans. */
function findChunkWithFans(): { cx: number; cz: number; group: THREE.Group } {
  for (let cx = 0; cx < 16; cx++) {
    for (let cz = 0; cz < 16; cz++) {
      const group = buildFanChunk(cx, cz);
      const positions = group.userData.ceilingFanWorldPositions as
        | number[]
        | undefined;
      if (positions?.length) return { cx, cz, group };
    }
  }
  throw new Error("no chunk with ceiling fans found in scan range");
}

describe("appendCeilingFans", () => {
  it("is deterministic per chunk coordinate", () => {
    const { cx, cz, group } = findChunkWithFans();
    const again = buildFanChunk(cx, cz);
    expect(again.userData.ceilingFanWorldPositions).toEqual(
      group.userData.ceilingFanWorldPositions,
    );
  });

  it("records one world-space xyz triple and one spinner per fan", () => {
    const { cx, cz, group } = findChunkWithFans();
    const positions = group.userData.ceilingFanWorldPositions as number[];
    const spinners = group.userData.ceilingFanSpinners as CeilingFanSpinner[];
    expect(positions.length % 3).toBe(0);
    expect(spinners.length).toBe(positions.length / 3);
    const ox = cx * CHUNK_SIZE;
    const oz = cz * CHUNK_SIZE;
    for (let i = 0; i < positions.length; i += 3) {
      expect(positions[i]!).toBeGreaterThan(ox);
      expect(positions[i]!).toBeLessThan(ox + CHUNK_SIZE);
      expect(positions[i + 1]!).toBeLessThan(WALL_HEIGHT);
      expect(positions[i + 2]!).toBeGreaterThan(oz);
      expect(positions[i + 2]!).toBeLessThan(oz + CHUNK_SIZE);
    }
    for (const s of spinners) {
      expect(s.speed).toBeGreaterThan(0);
      expect(s.root.parent).not.toBeNull();
    }
  });

  it("leaves userData untouched for a chunk that rolls zero fans", () => {
    for (let cx = 0; cx < 64; cx++) {
      const group = buildFanChunk(cx, 0);
      if (!group.userData.ceilingFanWorldPositions) {
        expect(group.userData.ceilingFanSpinners).toBeUndefined();
        expect(group.children).toHaveLength(0);
        return;
      }
    }
    throw new Error("no zero-fan chunk found in scan range");
  });
});

describe("updateCeilingFanAnimations", () => {
  it("spins each fan proportionally to time and its speed", () => {
    const { group } = findChunkWithFans();
    const spinners = group.userData.ceilingFanSpinners as CeilingFanSpinner[];
    updateCeilingFanAnimations(group, 2.5);
    for (const { root, speed } of spinners) {
      expect(root.rotation.y).toBeCloseTo(2.5 * speed);
    }
  });

  it("ignores groups without fan spinners", () => {
    const empty = new THREE.Group();
    expect(() => updateCeilingFanAnimations(empty, 1)).not.toThrow();
  });
});
