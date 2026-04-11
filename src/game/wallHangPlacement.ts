/** Door half-width (matches chunk perimeter door cutout). */
export const WALL_HANG_DOOR_HALF = 2.15;

/** Extra gap from door jamb / opening to the nearest edge of a wall item. */
const JAMB_CLEAR = 0.62;

/** Minimum gap from chunk corner along the wall to the nearest edge of a wall item. */
const CORNER_CLEAR = 0.82;

/** Minimum gap between wall hangings along the wall axis (meters). */
const GAP_ALONG = 0.14;

/** Minimum vertical gap between wall hangings when they share the same wall segment (meters). */
const GAP_Y = 0.09;

export type WallHangSlot = {
  at: number;
  halfSpan: number;
  yLo: number;
  yHi: number;
};

export type WallHangSlots = Record<number, WallHangSlot[]>;

function doorExcludeHalf(halfSpanAlongWall: number, S: number): {
  leftMax: number;
  rightMin: number;
} {
  const c = S * 0.5;
  const margin = WALL_HANG_DOOR_HALF + JAMB_CLEAR + halfSpanAlongWall;
  return { leftMax: c - margin, rightMin: c + margin };
}

function minNeighborDistance(
  u: number,
  wall: number,
  slots: WallHangSlots | undefined,
): number {
  const list = slots?.[wall];
  if (!list?.length) return 1e6;
  let m = Infinity;
  for (const s of list) {
    m = Math.min(m, Math.abs(u - s.at));
  }
  return m;
}

function wallHangPairOverlaps(
  at1: number,
  half1: number,
  yLo1: number,
  yHi1: number,
  at2: number,
  half2: number,
  yLo2: number,
  yHi2: number,
): boolean {
  const alongSeparate = Math.abs(at1 - at2) >= half1 + half2 + GAP_ALONG;
  if (alongSeparate) return false;
  const ySeparate = yHi1 + GAP_Y <= yLo2 || yHi2 + GAP_Y <= yLo1;
  if (ySeparate) return false;
  return true;
}

export function wallHangOverlapsExisting(
  at: number,
  halfSpan: number,
  yLo: number,
  yHi: number,
  wall: number,
  slots: WallHangSlots | undefined,
): boolean {
  const list = slots?.[wall];
  if (!list?.length) return false;
  for (const s of list) {
    if (
      wallHangPairOverlaps(
        at,
        halfSpan,
        yLo,
        yHi,
        s.at,
        s.halfSpan,
        s.yLo,
        s.yHi,
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Walls with fewer items first; ties are shuffled so placement stays varied.
 */
export function wallsOrderedSparseFirst(
  rnd: () => number,
  slots: WallHangSlots,
): number[] {
  const walls = [0, 1, 2, 3];
  walls.sort((a, b) => slots[a]!.length - slots[b]!.length);
  let i = 0;
  while (i < walls.length) {
    let j = i + 1;
    while (
      j < walls.length &&
      slots[walls[j]!]!.length === slots[walls[i]!]!.length
    ) {
      j++;
    }
    for (let k = j - 1; k > i; k--) {
      const pick = i + Math.floor(rnd() * (k - i + 1));
      const tmp = walls[k]!;
      walls[k] = walls[pick]!;
      walls[pick] = tmp;
    }
    i = j;
  }
  return walls;
}

/**
 * Prefer walls that already have fewer hangings so items spread around the room.
 */
export function pickWallPreferSparse(
  rnd: () => number,
  slots: WallHangSlots,
  sparseChance = 0.62,
): number {
  if (rnd() >= sparseChance) {
    return Math.floor(rnd() * 4);
  }
  const counts = [0, 1, 2, 3].map((w) => slots[w]!.length);
  const minC = Math.min(...counts);
  const choices = [0, 1, 2, 3].filter((w) => slots[w]!.length === minC);
  return choices[Math.floor(rnd() * choices.length)]!;
}

type Bands = { a: number; b: number }[];

function buildBands(
  uLo: number,
  uHi: number,
  leftMax: number,
  rightMin: number,
): Bands {
  const bands: Bands = [];
  const leftStart = uLo;
  const leftEnd = Math.min(leftMax, uHi);
  const rightStart = Math.max(rightMin, uLo);
  const rightEnd = uHi;
  if (leftEnd - leftStart > 0.06) bands.push({ a: leftStart, b: leftEnd });
  if (rightEnd - rightStart > 0.06) bands.push({ a: rightStart, b: rightEnd });
  return bands;
}

function sampleUniformInBands(rnd: () => number, bands: Bands): number | null {
  if (bands.length === 0) return null;
  let total = 0;
  for (const b of bands) total += b.b - b.a;
  let pick = rnd() * total;
  for (const b of bands) {
    const w = b.b - b.a;
    if (pick <= w) return b.a + rnd() * w;
    pick -= w;
  }
  return bands[0]!.a + rnd() * (bands[0]!.b - bands[0]!.a);
}

/**
 * Sample `along` the wall axis. Edges stay clear of corners and the doorway.
 * Returned positions do not overlap existing slots in along-wall or vertical extent
 * (within `GAP_ALONG` / `GAP_Y`). Returns null if no clear sample is found.
 */
export function sampleAlongWallHang(
  rnd: () => number,
  S: number,
  wall: number,
  halfSpanAlongWall: number,
  slots: WallHangSlots | undefined,
  yLo: number,
  yHi: number,
): number | null {
  const pad = CORNER_CLEAR + halfSpanAlongWall;
  const uLo = pad;
  const uHi = S - pad;
  if (uLo > uHi) {
    const u = S * 0.5;
    return wallHangOverlapsExisting(u, halfSpanAlongWall, yLo, yHi, wall, slots)
      ? null
      : u;
  }

  const { leftMax, rightMin } = doorExcludeHalf(halfSpanAlongWall, S);
  const bands = buildBands(uLo, uHi, leftMax, rightMin);
  if (bands.length === 0) {
    const u = clamp(S * 0.5, uLo, uHi);
    return wallHangOverlapsExisting(u, halfSpanAlongWall, yLo, yHi, wall, slots)
      ? null
      : u;
  }

  const candidateCount = 40;
  const valid: number[] = [];
  for (let i = 0; i < candidateCount; i++) {
    const u = sampleUniformInBands(rnd, bands);
    if (u === null) continue;
    if (!wallHangOverlapsExisting(u, halfSpanAlongWall, yLo, yHi, wall, slots)) {
      valid.push(u);
    }
  }

  if (valid.length > 0 && rnd() < 0.82) {
    let bestU = valid[0]!;
    let bestD = minNeighborDistance(bestU, wall, slots);
    for (let k = 1; k < valid.length; k++) {
      const u = valid[k]!;
      const d = minNeighborDistance(u, wall, slots);
      if (d > bestD) {
        bestD = d;
        bestU = u;
      }
    }
    return bestU;
  }

  if (valid.length > 0) {
    return valid[Math.floor(rnd() * valid.length)]!;
  }

  for (let i = 0; i < 140; i++) {
    const u = sampleUniformInBands(rnd, bands);
    if (
      u !== null &&
      !wallHangOverlapsExisting(u, halfSpanAlongWall, yLo, yHi, wall, slots)
    ) {
      return u;
    }
  }

  return null;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}
