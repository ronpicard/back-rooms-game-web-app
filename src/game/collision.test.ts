import { describe, expect, it } from "vitest";
import {
  PLAYER_HALF_XZ,
  bodiesLineOfSightClearXZ,
  circleIntersectsSolidsYRange,
  playerIntersectsSolids,
  resolveHorizontalMove,
  resolveHorizontalMoveWithRadius,
  segmentXZBlockedBySolids,
} from "./collision";

/** Wall slab covering x∈[1,2], z∈[-5,5], y∈[0,3]. */
const WALL = [1, 0, -5, 2, 3, 5] as const;
/** Ceiling slab above player torso (y∈[2, 3]). */
const HIGH_SLAB = [1, 2, -5, 2, 3, 5] as const;

describe("playerIntersectsSolids", () => {
  it("is false with no solids", () => {
    expect(playerIntersectsSolids(0, 0, [])).toBe(false);
  });

  it("is false when the disc is clear of the wall", () => {
    expect(playerIntersectsSolids(0, 0, WALL)).toBe(false);
  });

  it("is true when the disc overlaps the wall", () => {
    expect(playerIntersectsSolids(1.5, 0, WALL)).toBe(true);
  });

  it("treats contact at the AABB edge as overlap", () => {
    const justTouchingX = 1 - PLAYER_HALF_XZ;
    expect(playerIntersectsSolids(justTouchingX, 0, WALL)).toBe(false);
    expect(playerIntersectsSolids(justTouchingX + 0.001, 0, WALL)).toBe(true);
  });
});

describe("circleIntersectsSolidsYRange", () => {
  it("ignores solids whose Y range misses the query span", () => {
    expect(
      circleIntersectsSolidsYRange(1.5, 0, PLAYER_HALF_XZ, HIGH_SLAB, 0, 1.7),
    ).toBe(false);
  });

  it("hits when the query Y span overlaps the solid", () => {
    expect(
      circleIntersectsSolidsYRange(1.5, 0, PLAYER_HALF_XZ, HIGH_SLAB, 1.5, 2.5),
    ).toBe(true);
  });
});

describe("resolveHorizontalMove", () => {
  it("applies the full delta when the destination is free", () => {
    expect(resolveHorizontalMove(0, 0, 0.4, 0.3, [])).toEqual({ x: 0.4, z: 0.3 });
  });

  it("blocks a head-on move into a wall", () => {
    const next = resolveHorizontalMove(0, 0, 2, 0, WALL);
    expect(next.x).toBe(0);
    expect(next.z).toBe(0);
  });

  it("slides along a wall when one axis is blocked", () => {
    const next = resolveHorizontalMove(0, 0, 2, 1.5, WALL);
    expect(next.x).toBe(0);
    expect(next.z).toBe(1.5);
  });

  it("stays put when already overlapping a solid", () => {
    const next = resolveHorizontalMove(1.5, 0, 0.1, 0.1, WALL);
    expect(next).toEqual({ x: 1.5, z: 0 });
  });
});

describe("resolveHorizontalMoveWithRadius", () => {
  it("uses the supplied radius instead of the player collider", () => {
    const wide = resolveHorizontalMoveWithRadius(0, 0, 0.9, 0, WALL, 1.2);
    expect(wide.x).toBe(0);
    const narrow = resolveHorizontalMoveWithRadius(0, 0, 0.9, 0, WALL, 0.05);
    expect(narrow.x).toBeCloseTo(0.9);
  });
});

describe("segmentXZBlockedBySolids", () => {
  it("is false for an empty segment list", () => {
    expect(segmentXZBlockedBySolids(0, 0, 10, 0, [], 0, 2)).toBe(false);
  });

  it("detects a wall crossing in XZ", () => {
    expect(segmentXZBlockedBySolids(0, 0, 10, 0, WALL, 0, 2)).toBe(true);
  });

  it("ignores solids outside the Y query range", () => {
    expect(segmentXZBlockedBySolids(0, 0, 10, 0, HIGH_SLAB, 0, 1)).toBe(false);
  });

  it("is false when the segment misses the rectangle", () => {
    expect(segmentXZBlockedBySolids(0, 8, 10, 8, WALL, 0, 2)).toBe(false);
  });
});

describe("bodiesLineOfSightClearXZ", () => {
  it("is true when bodies are closer than the shortened-LOS threshold", () => {
    expect(
      bodiesLineOfSightClearXZ(0, 0, 0.2, 0, WALL, 0, 2, 0.22, 0.22),
    ).toBe(true);
  });

  it("is false when a wall sits between distant bodies", () => {
    expect(
      bodiesLineOfSightClearXZ(0, 0, 8, 0, WALL, 0, 2, 0.22, 0.22),
    ).toBe(false);
  });

  it("is true with a clear corridor", () => {
    expect(
      bodiesLineOfSightClearXZ(0, 0, 8, 0, [], 0, 2, 0.22, 0.22),
    ).toBe(true);
  });
});
