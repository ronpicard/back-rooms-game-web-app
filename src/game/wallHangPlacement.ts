/** Door half-width (matches chunk perimeter door cutout). */
export const WALL_HANG_DOOR_HALF = 2.15;

/** Extra gap from door jamb / opening to the nearest edge of a wall item. */
const JAMB_CLEAR = 0.62;

/** Minimum gap from chunk corner along the wall to the nearest edge of a wall item. */
const CORNER_CLEAR = 0.82;

export type WallHangSlot = { at: number; halfSpan: number };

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
 * Overlap with other hangings is allowed; we bias toward positions farther from
 * existing centers so clusters are less frequent.
 */
export function sampleAlongWallHang(
  rnd: () => number,
  S: number,
  wall: number,
  halfSpanAlongWall: number,
  slots: WallHangSlots | undefined,
): number {
  const pad = CORNER_CLEAR + halfSpanAlongWall;
  const uLo = pad;
  const uHi = S - pad;
  if (uLo > uHi) return S * 0.5;

  const { leftMax, rightMin } = doorExcludeHalf(halfSpanAlongWall, S);
  const bands = buildBands(uLo, uHi, leftMax, rightMin);
  if (bands.length === 0) {
    return clamp(S * 0.5, uLo, uHi);
  }

  const spreadBias = 0.8;
  const candidateCount = 28;

  if (rnd() < spreadBias) {
    let bestU = sampleUniformInBands(rnd, bands);
    if (bestU === null) return clamp(S * 0.28, uLo, uHi);
    let bestD = minNeighborDistance(bestU, wall, slots);
    for (let i = 1; i < candidateCount; i++) {
      const u = sampleUniformInBands(rnd, bands);
      if (u === null) continue;
      const d = minNeighborDistance(u, wall, slots);
      if (d > bestD) {
        bestD = d;
        bestU = u;
      }
    }
    return bestU;
  }

  const u = sampleUniformInBands(rnd, bands);
  return u ?? clamp(S * 0.28, uLo, uHi);
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}
