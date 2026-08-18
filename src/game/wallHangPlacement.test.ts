import { describe, expect, it } from "vitest";
import {
  pickWallPreferSparse,
  sampleAlongWallHang,
  wallHangOverlapsExisting,
  wallsOrderedSparseFirst,
  type WallHangSlot,
  type WallHangSlots,
} from "./wallHangPlacement";

function emptySlots(): WallHangSlots {
  return { 0: [], 1: [], 2: [], 3: [] };
}

function slot(
  at: number,
  halfSpan = 0.4,
  yLo = 1.2,
  yHi = 1.8,
): WallHangSlot {
  return { at, halfSpan, yLo, yHi };
}

function cycleRng(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length]!;
}

describe("wallHangOverlapsExisting", () => {
  it("is false when the wall has no slots", () => {
    expect(wallHangOverlapsExisting(4, 0.4, 1, 1.6, 0, emptySlots())).toBe(
      false,
    );
    expect(wallHangOverlapsExisting(4, 0.4, 1, 1.6, 0, undefined)).toBe(false);
  });

  it("is false when items are far apart along the wall", () => {
    const slots: WallHangSlots = { ...emptySlots(), 0: [slot(2)] };
    expect(wallHangOverlapsExisting(8, 0.4, 1.2, 1.8, 0, slots)).toBe(false);
  });

  it("is true when along-wall extents overlap at the same height", () => {
    const slots: WallHangSlots = { ...emptySlots(), 0: [slot(4)] };
    expect(wallHangOverlapsExisting(4.2, 0.4, 1.2, 1.8, 0, slots)).toBe(true);
  });

  it("allows vertical stacking when Y ranges are separated by GAP_Y", () => {
    const slots: WallHangSlots = { ...emptySlots(), 0: [slot(4, 0.4, 1.0, 1.4)] };
    expect(wallHangOverlapsExisting(4, 0.4, 1.6, 2.0, 0, slots)).toBe(false);
    expect(wallHangOverlapsExisting(4, 0.4, 1.41, 1.5, 0, slots)).toBe(true);
  });

  it("only checks slots on the requested wall", () => {
    const slots: WallHangSlots = { ...emptySlots(), 1: [slot(4)] };
    expect(wallHangOverlapsExisting(4, 0.4, 1.2, 1.8, 0, slots)).toBe(false);
  });
});

describe("wallsOrderedSparseFirst", () => {
  it("orders walls by hanging count, sparsest first", () => {
    const slots: WallHangSlots = {
      0: [slot(1)],
      1: [],
      2: [slot(1), slot(4)],
      3: [],
    };
    const order = wallsOrderedSparseFirst(() => 0, slots);
    expect(order.slice(0, 2).sort()).toEqual([1, 3]);
    expect(order.slice(2)).toEqual([0, 2]);
  });
});

describe("pickWallPreferSparse", () => {
  it("picks among the sparsest walls when the sparse roll succeeds", () => {
    const slots: WallHangSlots = {
      0: [slot(1)],
      1: [],
      2: [slot(1)],
      3: [slot(1), slot(2)],
    };
    expect(pickWallPreferSparse(() => 0, slots, 0.62)).toBe(1);
  });

  it("falls back to a uniform wall index when the sparse roll fails", () => {
    const slots: WallHangSlots = {
      0: [slot(1)],
      1: [],
      2: [slot(1)],
      3: [slot(1), slot(2)],
    };
    expect(pickWallPreferSparse(cycleRng([0.9, 0.6]), slots, 0.62)).toBe(2);
  });
});

describe("sampleAlongWallHang", () => {
  it("returns a position clear of corners and the doorway on an empty wall", () => {
    const u = sampleAlongWallHang(() => 0.25, 18, 0, 0.5, emptySlots(), 1.2, 1.8);
    expect(u).not.toBeNull();
    expect(u!).toBeGreaterThan(0.82 + 0.5);
    expect(u!).toBeLessThan(18 - (0.82 + 0.5));
    const doorLo = 18 * 0.5 - (2.15 + 0.62 + 0.5);
    const doorHi = 18 * 0.5 + (2.15 + 0.62 + 0.5);
    expect(u! < doorLo || u! > doorHi).toBe(true);
  });

  it("returns the room center when the wall is too short for padding", () => {
    expect(sampleAlongWallHang(() => 0, 1, 0, 1, emptySlots(), 1, 1.5)).toBe(
      0.5,
    );
  });

  it("returns null when the only fallback position already overlaps", () => {
    const slots: WallHangSlots = { ...emptySlots(), 0: [slot(0.5, 1, 1, 1.5)] };
    expect(sampleAlongWallHang(() => 0, 1, 0, 1, slots, 1, 1.5)).toBeNull();
  });
});
