import * as THREE from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackroomsMaterials } from "./materials";
import { ChunkWorld } from "./ChunkWorld";
import {
  CHUNK_SIZE,
  buildChunkGroup,
  disposeChunkGroup,
} from "./chunkBuilder";

vi.mock("./chunkBuilder", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./chunkBuilder")>();
  return {
    ...actual,
    buildChunkGroup: vi.fn((cx: number, cz: number) => {
      const g = new THREE.Group();
      g.userData.collisionAABBs = [cx, 0, cz, cx + 1, 1, cz + 1];
      g.userData.ceilingFanWorldPositions = [cx, 2, cz];
      g.userData.deskPhones = [{ cx, cz }];
      g.userData.thoughtProbes = [{ kind: "desk", seed: 1, x: cx, y: 0, z: cz }];
      return g;
    }),
    disposeChunkGroup: vi.fn(),
    updateCeilingLightAnimations: vi.fn(),
  };
});

const buildMock = vi.mocked(buildChunkGroup);
const disposeMock = vi.mocked(disposeChunkGroup);
const mats = {} as BackroomsMaterials;

beforeEach(() => {
  buildMock.mockClear();
  disposeMock.mockClear();
});

describe("ChunkWorld.cell", () => {
  it("floors world XZ to chunk coordinates", () => {
    expect(ChunkWorld.cell(0, 0)).toEqual({ cx: 0, cz: 0 });
    expect(ChunkWorld.cell(CHUNK_SIZE - 0.01, 0)).toEqual({ cx: 0, cz: 0 });
    expect(ChunkWorld.cell(CHUNK_SIZE, CHUNK_SIZE * 2)).toEqual({
      cx: 1,
      cz: 2,
    });
  });

  it("maps negative positions to negative cells", () => {
    expect(ChunkWorld.cell(-0.01, -0.01)).toEqual({ cx: -1, cz: -1 });
    expect(ChunkWorld.cell(-CHUNK_SIZE, 0)).toEqual({ cx: -1, cz: 0 });
  });
});

describe("ChunkWorld.update", () => {
  it("loads the full (2r+1)² square around the player", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 2);
    world.update(0, 0);
    expect(world.loadedChunkCount).toBe(25);
    expect(scene.children).toHaveLength(25);
  });

  it("skips far corners when maxManhattan is set", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 2, 3);
    world.update(0, 0);
    // 5×5 square minus the four |dx|+|dz| = 4 corners.
    expect(world.loadedChunkCount).toBe(21);
  });

  it("does not rebuild chunks that are already loaded", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 1);
    world.update(0, 0);
    const builds = buildMock.mock.calls.length;
    world.update(0.5, 0.5);
    expect(buildMock.mock.calls.length).toBe(builds);
    expect(world.loadedChunkCount).toBe(9);
  });

  it("unloads and disposes chunks that leave the radius", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 1);
    world.update(0, 0);
    world.update(CHUNK_SIZE * 10, 0);
    // All 9 original chunks are out of range of the new center.
    expect(disposeMock).toHaveBeenCalledTimes(9);
    expect(world.loadedChunkCount).toBe(9);
    expect(scene.children).toHaveLength(9);
  });
});

describe("ChunkWorld.dispose", () => {
  it("removes and disposes every loaded chunk", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 1);
    world.update(0, 0);
    world.dispose();
    expect(world.loadedChunkCount).toBe(0);
    expect(scene.children).toHaveLength(0);
    expect(disposeMock).toHaveBeenCalledTimes(9);
  });
});

describe("ChunkWorld aggregation", () => {
  it("merges collision AABBs from all loaded chunks", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 1);
    world.update(0, 0);
    const flat = world.getCollisionAABBs();
    expect(flat.length).toBe(9 * 6);
  });

  it("returns empty frame caches before syncFrameDerivedCaches", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 1);
    world.update(0, 0);
    expect(world.getCeilingFanWorldPositions()).toHaveLength(0);
    expect(world.getDeskPhoneRecords()).toHaveLength(0);
    expect(world.getThoughtProbes()).toHaveLength(0);
  });

  it("aggregates fans, phones, and probes after syncFrameDerivedCaches", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 1);
    world.update(0, 0);
    world.syncFrameDerivedCaches();
    expect(world.getCeilingFanWorldPositions().length).toBe(9 * 3);
    expect(world.getDeskPhoneRecords()).toHaveLength(9);
    expect(world.getThoughtProbes()).toHaveLength(9);
  });

  it("drops unloaded chunks from the caches on the next sync", () => {
    const scene = new THREE.Scene();
    const world = new ChunkWorld(scene, mats, 1);
    world.update(0, 0);
    world.syncFrameDerivedCaches();
    world.update(CHUNK_SIZE * 10, 0);
    world.syncFrameDerivedCaches();
    expect(world.getDeskPhoneRecords()).toHaveLength(9);
    const phones = world.getDeskPhoneRecords() as readonly { cx: number }[];
    for (const p of phones) {
      expect(p.cx).toBeGreaterThanOrEqual(9);
    }
  });
});
