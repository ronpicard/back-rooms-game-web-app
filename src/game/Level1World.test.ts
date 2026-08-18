import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CHUNK_SIZE, WALL_HEIGHT } from "./chunkBuilder";
import {
  LEVEL_EXIT_CX,
  LEVEL_EXIT_CZ,
  LEVEL_EXIT_DOOR_HEIGHT,
  LEVEL_EXIT_DOOR_WIDTH,
  LEVEL_GRID_SIZE,
  LEVEL_LAYOUT_SEED,
  LEVEL_SPAWN_CX,
  LEVEL_SPAWN_CZ,
  Level1World,
  deriveLevel1Params,
  level1ExitDoorCollisionAABBs,
  level1ExitDoorPivotPosition,
  level1ExitSouthInfillCollisionAABBs,
  level1GridWallMask,
} from "./Level1World";

function assertFlatAabbs(flat: readonly number[]): void {
  expect(flat.length % 6).toBe(0);
  expect(flat.length).toBeGreaterThan(0);
  for (let i = 0; i < flat.length; i += 6) {
    expect(flat[i]!).toBeLessThan(flat[i + 3]!);
    expect(flat[i + 1]!).toBeLessThan(flat[i + 4]!);
    expect(flat[i + 2]!).toBeLessThan(flat[i + 5]!);
  }
}

describe("deriveLevel1Params", () => {
  it("is deterministic for a given layout seed", () => {
    const a = deriveLevel1Params(LEVEL_LAYOUT_SEED);
    const b = deriveLevel1Params(LEVEL_LAYOUT_SEED);
    expect(a.keyCx).toBe(b.keyCx);
    expect(a.keyCz).toBe(b.keyCz);
    expect(a.keyWorld.equals(b.keyWorld)).toBe(true);
  });

  it("never places the key in the spawn or exit cells", () => {
    for (const seed of [0, 1, LEVEL_LAYOUT_SEED, 0xabcdef]) {
      const { keyCx, keyCz } = deriveLevel1Params(seed);
      const spawn = keyCx === LEVEL_SPAWN_CX && keyCz === LEVEL_SPAWN_CZ;
      const exit = keyCx === LEVEL_EXIT_CX && keyCz === LEVEL_EXIT_CZ;
      expect(spawn).toBe(false);
      expect(exit).toBe(false);
      expect(keyCx).toBeGreaterThanOrEqual(0);
      expect(keyCx).toBeLessThan(LEVEL_GRID_SIZE);
      expect(keyCz).toBeGreaterThanOrEqual(0);
      expect(keyCz).toBeLessThan(LEVEL_GRID_SIZE);
    }
  });

  it("centers the key in its cell and puts the win volume south of the exit", () => {
    const d = deriveLevel1Params(LEVEL_LAYOUT_SEED);
    expect(d.keyWorld.x).toBe(d.keyCx * CHUNK_SIZE + CHUNK_SIZE * 0.5);
    expect(d.keyWorld.z).toBe(d.keyCz * CHUNK_SIZE + CHUNK_SIZE * 0.5);
    const southEdge = (LEVEL_EXIT_CZ + 1) * CHUNK_SIZE;
    expect(d.exitMin.z).toBeLessThan(southEdge);
    expect(d.exitMax.z).toBeGreaterThan(southEdge);
    expect(d.exitMax.y).toBe(WALL_HEIGHT);
  });
});

describe("level1GridWallMask", () => {
  it("closes the outer perimeter except the exit south doorway", () => {
    expect(level1GridWallMask(0, 0)).toEqual({
      openNorth: false,
      openSouth: true,
      openWest: false,
      openEast: true,
    });
    expect(level1GridWallMask(4, 4)).toEqual({
      openNorth: true,
      openSouth: true,
      openWest: true,
      openEast: false,
    });
    expect(level1GridWallMask(4, 0).openSouth).toBe(true);
    expect(level1GridWallMask(4, 0).openEast).toBe(false);
  });

  it("opens interior doorways on all four sides", () => {
    expect(level1GridWallMask(2, 2)).toEqual({
      openNorth: true,
      openSouth: true,
      openWest: true,
      openEast: true,
    });
  });
});

describe("exit collision helpers", () => {
  it("builds a single AABB covering the locked exit door", () => {
    const door = level1ExitDoorCollisionAABBs();
    expect(door).toHaveLength(6);
    assertFlatAabbs(door);
    const width = door[3]! - door[0]!;
    expect(width).toBeCloseTo(LEVEL_EXIT_DOOR_WIDTH);
    expect(door[4]!).toBeGreaterThan(LEVEL_EXIT_DOOR_HEIGHT);
  });

  it("builds infill AABBs beside and above the narrow exit door", () => {
    const infill = level1ExitSouthInfillCollisionAABBs();
    assertFlatAabbs(infill);
    expect(infill.length / 6).toBe(3);
  });

  it("places the door pivot on the west jamb of the south opening", () => {
    const pivot = new THREE.Vector3();
    level1ExitDoorPivotPosition(pivot);
    const mid =
      LEVEL_EXIT_CX * CHUNK_SIZE + CHUNK_SIZE * 0.5 - LEVEL_EXIT_DOOR_WIDTH * 0.5;
    expect(pivot.x).toBeCloseTo(mid);
    expect(pivot.y).toBe(0);
    expect(pivot.z).toBeCloseTo((LEVEL_EXIT_CZ + 1) * CHUNK_SIZE - 0.16);
  });
});

describe("Level1World static helpers", () => {
  it("maps world XZ onto chunk indices", () => {
    expect(Level1World.cellFromWorld(0, 0)).toEqual({ cx: 0, cz: 0 });
    expect(Level1World.cellFromWorld(CHUNK_SIZE - 0.01, CHUNK_SIZE - 0.01)).toEqual(
      { cx: 0, cz: 0 },
    );
    expect(Level1World.cellFromWorld(CHUNK_SIZE, CHUNK_SIZE)).toEqual({
      cx: 1,
      cz: 1,
    });
    expect(Level1World.cellFromWorld(-0.1, -0.1)).toEqual({ cx: -1, cz: -1 });
  });

  it("spawns the player in the south-west cell and the monster in the exit cell", () => {
    const spawn = new THREE.Vector3();
    const monster = new THREE.Vector3();
    Level1World.spawnPosition(spawn);
    Level1World.monsterStart(monster);
    expect(Level1World.cellFromWorld(spawn.x, spawn.z)).toEqual({
      cx: LEVEL_SPAWN_CX,
      cz: LEVEL_SPAWN_CZ,
    });
    expect(Level1World.cellFromWorld(monster.x, monster.z)).toEqual({
      cx: LEVEL_EXIT_CX,
      cz: LEVEL_EXIT_CZ,
    });
    expect(spawn.y).toBe(1.62);
  });

  it("yaws the spawn camera toward the east doorway", () => {
    const cam = new THREE.Object3D();
    Level1World.applySpawnCameraRotation(cam);
    expect(cam.rotation.order).toBe("YXZ");
    expect(cam.rotation.x).toBe(0);
    expect(cam.rotation.z).toBe(0);
    expect(cam.rotation.y).not.toBe(0);
  });
});
