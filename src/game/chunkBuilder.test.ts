import { describe, expect, it } from "vitest";
import {
  CHUNK_SIZE,
  CORRIDOR_WALLS_ALL_OPEN,
  chunkObstacleBoxesLocal,
  chunkRngSeed,
  chunkSolidAABBs,
  getCeilingLightKind,
  hash2,
  type CorridorWallMask,
} from "./chunkBuilder";

const ALL_CLOSED: CorridorWallMask = {
  openNorth: false,
  openSouth: false,
  openWest: false,
  openEast: false,
};

describe("hash2 / chunkRngSeed", () => {
  it("is deterministic and sensitive to coordinates", () => {
    expect(hash2(0, 0)).toBe(hash2(0, 0));
    expect(hash2(1, 0)).not.toBe(hash2(0, 1));
  });

  it("matches hash2 when layoutSeed is 0", () => {
    expect(chunkRngSeed(3, 4, 0)).toBe(hash2(3, 4));
  });

  it("mixes a non-zero layout seed into the per-chunk seed", () => {
    expect(chunkRngSeed(3, 4, 1)).not.toBe(hash2(3, 4));
    expect(chunkRngSeed(3, 4, 1)).toBe(chunkRngSeed(3, 4, 1));
    expect(chunkRngSeed(3, 4, 1)).not.toBe(chunkRngSeed(3, 4, 2));
  });
});

describe("chunkSolidAABBs", () => {
  it("emits world-space min/max sextuples offset by chunk origin", () => {
    const cx = 2;
    const cz = 3;
    const flat = chunkSolidAABBs(cx, cz, hash2(cx, cz), CORRIDOR_WALLS_ALL_OPEN);
    expect(flat.length % 6).toBe(0);
    expect(flat.length).toBeGreaterThan(0);
    const ox = cx * CHUNK_SIZE;
    const oz = cz * CHUNK_SIZE;
    for (let i = 0; i < flat.length; i += 6) {
      expect(flat[i]!).toBeLessThan(flat[i + 3]!);
      expect(flat[i + 1]!).toBeLessThan(flat[i + 4]!);
      expect(flat[i + 2]!).toBeLessThan(flat[i + 5]!);
      expect(flat[i]!).toBeGreaterThanOrEqual(ox - 0.01);
      expect(flat[i + 3]!).toBeLessThanOrEqual(ox + CHUNK_SIZE + 0.01);
      expect(flat[i + 2]!).toBeGreaterThanOrEqual(oz - 0.01);
      expect(flat[i + 5]!).toBeLessThanOrEqual(oz + CHUNK_SIZE + 0.01);
    }
  });

  it("uses fewer perimeter boxes when all walls are closed", () => {
    const seed = hash2(0, 0);
    const open = chunkObstacleBoxesLocal(0, 0, seed, CORRIDOR_WALLS_ALL_OPEN);
    const closed = chunkObstacleBoxesLocal(0, 0, seed, ALL_CLOSED);
    expect(open.length).toBeGreaterThan(closed.length);
  });
});

describe("getCeilingLightKind", () => {
  it("uses the full-grid fluorescent layout in every cell", () => {
    expect(getCeilingLightKind(0, 0)).toBe("all_lit");
    expect(getCeilingLightKind(4, 4, 99)).toBe("all_lit");
  });
});
