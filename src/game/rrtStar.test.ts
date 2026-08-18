import { afterEach, describe, expect, it, vi } from "vitest";
import { planRRTStarPath, type Rect2, type Vec2 } from "./rrtStar";

function seedRandom(seed = 1): void {
  let s = seed >>> 0;
  vi.spyOn(Math, "random").mockImplementation(() => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  });
}

function inflate(r: Rect2, margin: number): Rect2 {
  return {
    minX: r.minX - margin,
    maxX: r.maxX + margin,
    minZ: r.minZ - margin,
    maxZ: r.maxZ + margin,
  };
}

function pointInRect(p: Vec2, r: Rect2): boolean {
  return p.x >= r.minX && p.x <= r.maxX && p.z >= r.minZ && p.z <= r.maxZ;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("planRRTStarPath", () => {
  const bounds: Rect2 = { minX: -4, maxX: 14, minZ: -10, maxZ: 10 };

  it("returns a polyline that starts at `start` in open space", () => {
    seedRandom();
    const start = { x: 0, z: 0 };
    const goal = { x: 8, z: 0 };
    const path = planRRTStarPath(start, goal, [], bounds, 0.3, {
      maxIter: 80,
      goalReach: 1.15,
    });
    expect(path.length).toBeGreaterThanOrEqual(1);
    expect(path[0]).toEqual(start);
    const last = path[path.length - 1]!;
    expect(Math.hypot(last.x - goal.x, last.z - goal.z)).toBeLessThan(1.2);
  });

  it("appends the goal when the last node can connect in a straight line", () => {
    seedRandom(42);
    const start = { x: 0, z: 0 };
    const goal = { x: 2, z: 0 };
    const path = planRRTStarPath(start, goal, [], bounds, 0.2, {
      maxIter: 40,
      step: 1.35,
      goalReach: 1.15,
    });
    const last = path[path.length - 1]!;
    expect(last).toEqual(goal);
  });

  it("keeps path vertices outside inflated obstacles", () => {
    seedRandom(7);
    const start = { x: 0, z: 0 };
    const goal = { x: 10, z: 0 };
    const wall: Rect2 = { minX: 4, maxX: 6, minZ: -8, maxZ: 8 };
    const agentRadius = 0.3;
    const clearance = 0.34;
    const path = planRRTStarPath(start, goal, [wall], bounds, agentRadius, {
      maxIter: 500,
      clearanceMargin: clearance,
    });
    const blocked = inflate(wall, agentRadius + clearance);
    for (const p of path) {
      expect(pointInRect(p, blocked)).toBe(false);
    }
    expect(path[0]).toEqual(start);
  });
});
