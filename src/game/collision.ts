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
  let x = posX;
  let z = posZ;
  const tryX = posX + deltaX;
  if (!circleIntersectsSolids(tryX, z, halfXZ, flatAABBs)) x = tryX;
  const tryZ = z + deltaZ;
  if (!circleIntersectsSolids(x, tryZ, halfXZ, flatAABBs)) z = tryZ;
  return { x, z };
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
