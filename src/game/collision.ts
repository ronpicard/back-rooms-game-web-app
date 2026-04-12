/** Horizontal half-width of the player collider (meters). */
export const PLAYER_HALF_XZ = 0.22;
/** Body center Y; with PLAYER_HALF_Y gives feet ≈ 0 and top ≈ 1.7 m. */
export const PLAYER_BODY_CENTER_Y = 0.85;
export const PLAYER_HALF_Y = 0.85;

/**
 * Flat AABBs: [minX, minY, minZ, maxX, maxY, maxZ, ...]
 */
export function playerIntersectsSolids(
  posX: number,
  posZ: number,
  flatAABBs: readonly number[],
): boolean {
  return circleIntersectsSolids(posX, posZ, PLAYER_HALF_XZ, flatAABBs);
}

export function resolveHorizontalMove(
  posX: number,
  posZ: number,
  deltaX: number,
  deltaZ: number,
  flatAABBs: readonly number[],
): { x: number; z: number } {
  return resolveHorizontalMoveWithRadius(
    posX,
    posZ,
    deltaX,
    deltaZ,
    flatAABBs,
    PLAYER_HALF_XZ,
  );
}

export function resolveHorizontalMoveWithRadius(
  posX: number,
  posZ: number,
  deltaX: number,
  deltaZ: number,
  flatAABBs: readonly number[],
  halfXZ: number,
): { x: number; z: number } {
  const destX = posX + deltaX;
  const destZ = posZ + deltaZ;
  if (!circleIntersectsSolids(destX, destZ, halfXZ, flatAABBs)) {
    return { x: destX, z: destZ };
  }

  const tryOrder = (xFirst: boolean): { x: number; z: number } => {
    let x = posX;
    let z = posZ;
    if (xFirst) {
      if (!circleIntersectsSolids(posX + deltaX, z, halfXZ, flatAABBs)) {
        x = posX + deltaX;
      }
      if (!circleIntersectsSolids(x, posZ + deltaZ, halfXZ, flatAABBs)) {
        z = posZ + deltaZ;
      }
    } else {
      if (!circleIntersectsSolids(x, posZ + deltaZ, halfXZ, flatAABBs)) {
        z = posZ + deltaZ;
      }
      if (!circleIntersectsSolids(posX + deltaX, z, halfXZ, flatAABBs)) {
        x = posX + deltaX;
      }
    }
    return { x, z };
  };

  const a = tryOrder(true);
  const b = tryOrder(false);
  const badA = circleIntersectsSolids(a.x, a.z, halfXZ, flatAABBs);
  const badB = circleIntersectsSolids(b.x, b.z, halfXZ, flatAABBs);
  if (!badA && !badB) {
    const errA =
      Math.abs(a.x - destX) + Math.abs(a.z - destZ);
    const errB =
      Math.abs(b.x - destX) + Math.abs(b.z - destZ);
    return errA <= errB ? a : b;
  }
  if (!badA) return a;
  if (!badB) return b;
  return { x: posX, z: posZ };
}

/** Horizontal disc vs AABBs, with an explicit vertical span (e.g. creature vs player torso). */
export function circleIntersectsSolidsYRange(
  posX: number,
  posZ: number,
  halfXZ: number,
  flatAABBs: readonly number[],
  minY: number,
  maxY: number,
): boolean {
  const minX = posX - halfXZ;
  const maxX = posX + halfXZ;
  const minZ = posZ - halfXZ;
  const maxZ = posZ + halfXZ;

  for (let i = 0; i < flatAABBs.length; i += 6) {
    const bx0 = flatAABBs[i]!;
    const by0 = flatAABBs[i + 1]!;
    const bz0 = flatAABBs[i + 2]!;
    const bx1 = flatAABBs[i + 3]!;
    const by1 = flatAABBs[i + 4]!;
    const bz1 = flatAABBs[i + 5]!;
    if (
      minX < bx1 &&
      maxX > bx0 &&
      minY < by1 &&
      maxY > by0 &&
      minZ < bz1 &&
      maxZ > bz0
    ) {
      return true;
    }
  }
  return false;
}

function circleIntersectsSolids(
  posX: number,
  posZ: number,
  halfXZ: number,
  flatAABBs: readonly number[],
): boolean {
  return circleIntersectsSolidsYRange(
    posX,
    posZ,
    halfXZ,
    flatAABBs,
    PLAYER_BODY_CENTER_Y - PLAYER_HALF_Y,
    PLAYER_BODY_CENTER_Y + PLAYER_HALF_Y,
  );
}

/**
 * Segment (x0,z0)→(x1,z1) intersects the XZ footprint of the rectangle with positive-length overlap
 * inside the segment (endpoints excluded by a small margin).
 */
function segmentXZCrossesRectInterior(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
): boolean {
  const dx = x1 - x0;
  const dz = z1 - z0;
  let u0 = 0;
  let u1 = 1;
  const EPS = 1e-10;

  const clip = (p: number, q: number, a: number, b: number): boolean => {
    if (Math.abs(q) < EPS) {
      if (p < a || p > b) return false;
      return true;
    }
    const inv = 1 / q;
    let tA = (a - p) * inv;
    let tB = (b - p) * inv;
    if (tA > tB) {
      const s = tA;
      tA = tB;
      tB = s;
    }
    u0 = Math.max(u0, tA);
    u1 = Math.min(u1, tB);
    return u0 <= u1;
  };

  if (!clip(x0, dx, minX, maxX)) return false;
  if (!clip(z0, dz, minZ, maxZ)) return false;
  const margin = 0.002;
  return u0 < u1 - margin && u0 < 1 - margin && u1 > margin;
}

/**
 * True if some solid (Y overlaps [yMin,yMax]) blocks line-of-sight along the open segment in XZ.
 */
export function segmentXZBlockedBySolids(
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  flatAABBs: readonly number[],
  yMin: number,
  yMax: number,
): boolean {
  for (let i = 0; i < flatAABBs.length; i += 6) {
    const bx0 = flatAABBs[i]!;
    const by0 = flatAABBs[i + 1]!;
    const bz0 = flatAABBs[i + 2]!;
    const bx1 = flatAABBs[i + 3]!;
    const by1 = flatAABBs[i + 4]!;
    const bz1 = flatAABBs[i + 5]!;
    if (by1 < yMin || by0 > yMax) continue;
    const rx0 = Math.min(bx0, bx1);
    const rx1 = Math.max(bx0, bx1);
    const rz0 = Math.min(bz0, bz1);
    const rz1 = Math.max(bz0, bz1);
    if (
      segmentXZCrossesRectInterior(
        x0,
        z0,
        x1,
        z1,
        rx0,
        rx1,
        rz0,
        rz1,
      )
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Horizontal LOS from body A to body B (XZ), shortened by collider half-widths so endpoint
 * overlap with geometry is ignored. Uses solids whose AABB overlaps [yMin,yMax] (torso height).
 */
export function bodiesLineOfSightClearXZ(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  flatAABBs: readonly number[],
  yMin: number,
  yMax: number,
  halfA: number,
  halfB: number,
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const L = Math.hypot(dx, dz);
  const need = halfA + halfB + 0.06;
  if (L <= need) return true;
  const ux = dx / L;
  const uz = dz / L;
  const x0 = ax + ux * halfA;
  const z0 = az + uz * halfA;
  const x1 = bx - ux * halfB;
  const z1 = bz - uz * halfB;
  return !segmentXZBlockedBySolids(x0, z0, x1, z1, flatAABBs, yMin, yMax);
}
