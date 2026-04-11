import * as THREE from "three";
import { resolveHorizontalMoveWithRadius } from "./collision";
import { CHUNK_SIZE } from "./chunkBuilder";
import { planRRTStarPath, type Rect2, type Vec2 } from "./rrtStar";
import { Level1World, LEVEL_GRID_SIZE } from "./Level1World";

export const MONSTER_HALF_XZ = 0.34;
const WANDER_SPEED = 2.48;
const CHASE_SPEED = 4.25;
const LUNGE_SPEED = 6.85;
const TURN_RATE_CHASE = 5.85;
const TURN_RATE_WANDER = 5.05;

/**
 * Hunt / pathfinding: creature moves toward you anywhere on the floor (needs full diagonal
 * on the 5×5 grid so it leaves the far corner). This is separate from encounter audio.
 */
/**
 * First time you enter this radius, the creature picks you up (roughly two rooms — not map-wide,
 * so it can wander until you get uncomfortably close).
 */
const TRACK_ACQUIRE_INITIAL = CHUNK_SIZE * 1.65;
/** After it has lost you once, you must get back within about one room to be noticed again. */
const TRACK_ACQUIRE_AFTER_LOSS = CHUNK_SIZE * 0.96;
/** About one room away — it stops chasing and wanders until you enter the re-acquire radius. */
const TRACK_LOSE_DISTANCE = CHUNK_SIZE * 1.08;
const CATCH_START_DIST = 1.05;
const HIT_DIST = 0.42;
const RRT_REPLAN = 0.38;
const WAYPOINT_REACH = 0.78;
/** Stand this far inside the room from the shared chunk edge — deeper in the gap reduces doorway snags. */
const DOOR_STANDOFF = 0.52;

export type CatchPhase = "none" | "turn" | "lunge" | "done";

function collisionXZRects(flat: readonly number[], yLo: number, yHi: number): Rect2[] {
  const out: Rect2[] = [];
  for (let i = 0; i < flat.length; i += 6) {
    const minY = flat[i + 1]!;
    const maxY = flat[i + 4]!;
    if (maxY < yLo || minY > yHi) continue;
    out.push({
      minX: flat[i]!,
      maxX: flat[i + 3]!,
      minZ: flat[i + 2]!,
      maxZ: flat[i + 5]!,
    });
  }
  return out;
}

function roomBoundsCell(cx: number, cz: number): Rect2 {
  const pad = 0.62;
  return {
    minX: cx * CHUNK_SIZE + pad,
    maxX: (cx + 1) * CHUNK_SIZE - pad,
    minZ: cz * CHUNK_SIZE + pad,
    maxZ: (cz + 1) * CHUNK_SIZE - pad,
  };
}

/** Doorway waypoint on the shared edge between the monster cell and the cell toward the player. */
function crossGridDoorTarget(mx: number, mz: number, px: number, pz: number): Vec2 {
  const mCx = Math.floor(mx / CHUNK_SIZE);
  const mCz = Math.floor(mz / CHUNK_SIZE);
  const pCx = Math.floor(px / CHUNK_SIZE);
  const pCz = Math.floor(pz / CHUNK_SIZE);
  const mid = CHUNK_SIZE * 0.5;
  if (mCx === pCx && mCz === pCz) return { x: px, z: pz };
  if (mCx !== pCx && mCz !== pCz) {
    if (Math.abs(pCx - mCx) >= Math.abs(pCz - mCz)) {
      if (pCx > mCx) return { x: (mCx + 1) * CHUNK_SIZE - DOOR_STANDOFF, z: mCz * CHUNK_SIZE + mid };
      return { x: mCx * CHUNK_SIZE + DOOR_STANDOFF, z: mCz * CHUNK_SIZE + mid };
    }
    if (pCz > mCz) return { x: mCx * CHUNK_SIZE + mid, z: (mCz + 1) * CHUNK_SIZE - DOOR_STANDOFF };
    return { x: mCx * CHUNK_SIZE + mid, z: mCz * CHUNK_SIZE + DOOR_STANDOFF };
  }
  if (mCx !== pCx) {
    if (pCx > mCx) return { x: (mCx + 1) * CHUNK_SIZE - DOOR_STANDOFF, z: mCz * CHUNK_SIZE + mid };
    return { x: mCx * CHUNK_SIZE + DOOR_STANDOFF, z: mCz * CHUNK_SIZE + mid };
  }
  if (pCz > mCz) return { x: mCx * CHUNK_SIZE + mid, z: (mCz + 1) * CHUNK_SIZE - DOOR_STANDOFF };
  return { x: mCx * CHUNK_SIZE + mid, z: mCz * CHUNK_SIZE + DOOR_STANDOFF };
}

/** Doorway waypoint toward chunk `(goalCx, goalCz)` (wander target room). */
function crossGridDoorTargetToCell(
  mx: number,
  mz: number,
  goalCx: number,
  goalCz: number,
): Vec2 {
  const mCx = Math.floor(mx / CHUNK_SIZE);
  const mCz = Math.floor(mz / CHUNK_SIZE);
  const mid = CHUNK_SIZE * 0.5;
  if (mCx === goalCx && mCz === goalCz) return { x: mx, z: mz };
  if (mCx !== goalCx && mCz !== goalCz) {
    if (Math.abs(goalCx - mCx) >= Math.abs(goalCz - mCz)) {
      if (goalCx > mCx) return { x: (mCx + 1) * CHUNK_SIZE - DOOR_STANDOFF, z: mCz * CHUNK_SIZE + mid };
      return { x: mCx * CHUNK_SIZE + DOOR_STANDOFF, z: mCz * CHUNK_SIZE + mid };
    }
    if (goalCz > mCz) return { x: mCx * CHUNK_SIZE + mid, z: (mCz + 1) * CHUNK_SIZE - DOOR_STANDOFF };
    return { x: mCx * CHUNK_SIZE + mid, z: mCz * CHUNK_SIZE + DOOR_STANDOFF };
  }
  if (mCx !== goalCx) {
    if (goalCx > mCx) return { x: (mCx + 1) * CHUNK_SIZE - DOOR_STANDOFF, z: mCz * CHUNK_SIZE + mid };
    return { x: mCx * CHUNK_SIZE + DOOR_STANDOFF, z: mCz * CHUNK_SIZE + mid };
  }
  if (goalCz > mCz) return { x: mCx * CHUNK_SIZE + mid, z: (mCz + 1) * CHUNK_SIZE - DOOR_STANDOFF };
  return { x: mCx * CHUNK_SIZE + mid, z: mCz * CHUNK_SIZE + DOOR_STANDOFF };
}

/** Step past the doorway toward `(ax,az)` so the creature commits to the next room. */
function penetrateThroughDoor(door: Vec2, ax: number, az: number, depth: number): Vec2 {
  const ux = ax - door.x;
  const uz = az - door.z;
  const len = Math.hypot(ux, uz);
  if (len < 0.12) return door;
  const s = depth / len;
  return { x: door.x + ux * s, z: door.z + uz * s };
}

function chaseCrossRoomSteerTarget(mx: number, mz: number, px: number, pz: number): Vec2 {
  const door = crossGridDoorTarget(mx, mz, px, pz);
  const dDoor = Math.hypot(door.x - mx, door.z - mz);
  if (dDoor > 2.35) return door;
  return penetrateThroughDoor(door, px, pz, 1.62);
}

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Original creature silhouette: hunched body, “flower” maw of tapered petals, emissive maw/eyes.
 * (Inspired by classic monster-maw tropes; not an official Demogorgon asset.)
 */
export function createMonsterMesh(): THREE.Group {
  const g = new THREE.Group();
  g.name = "level1-monster";

  const skin = new THREE.MeshStandardMaterial({
    color: 0x241018,
    roughness: 0.92,
    metalness: 0.06,
    emissive: 0x0a0406,
    emissiveIntensity: 0.08,
  });
  const mawGloss = new THREE.MeshStandardMaterial({
    color: 0x1a080c,
    roughness: 0.78,
    metalness: 0.12,
    emissive: 0x5a1028,
    emissiveIntensity: 0.55,
  });
  const vein = new THREE.MeshStandardMaterial({
    color: 0x2a1420,
    roughness: 0.85,
    metalness: 0.04,
    emissive: 0x280818,
    emissiveIntensity: 0.18,
  });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0xff1a0a,
    emissive: 0xff2200,
    emissiveIntensity: 1.35,
    roughness: 0.25,
    metalness: 0.15,
  });

  const pelvis = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.36, 0.42, 6, 10),
    skin,
  );
  pelvis.position.y = 0.52;
  g.add(pelvis);

  const torso = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.44, 0.95, 6, 12),
    skin,
  );
  torso.position.y = 1.12;
  torso.scale.set(1, 1, 0.82);
  g.add(torso);

  const hunch = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), skin);
  hunch.position.set(0, 1.52, -0.18);
  hunch.scale.set(1.1, 0.75, 0.9);
  g.add(hunch);

  const shoulderL = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.14, 0.72, 8),
    skin,
  );
  shoulderL.rotation.z = Math.PI / 2.3;
  shoulderL.rotation.x = 0.35;
  shoulderL.position.set(-0.52, 1.38, 0.05);
  g.add(shoulderL);
  const shoulderR = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.14, 0.72, 8),
    skin,
  );
  shoulderR.rotation.z = -Math.PI / 2.3;
  shoulderR.rotation.x = -0.35;
  shoulderR.position.set(0.52, 1.38, 0.05);
  g.add(shoulderR);

  const foreL = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.08, 0.62, 6),
    vein,
  );
  foreL.rotation.z = Math.PI / 2.5;
  foreL.position.set(-0.78, 0.92, 0.12);
  g.add(foreL);
  const foreR = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.08, 0.62, 6),
    vein,
  );
  foreR.rotation.z = -Math.PI / 2.5;
  foreR.position.set(0.78, 0.92, 0.12);
  g.add(foreR);

  const clawL = new THREE.Mesh(
    new THREE.ConeGeometry(0.05, 0.28, 5),
    mawGloss,
  );
  clawL.rotation.x = Math.PI / 2;
  clawL.position.set(-0.95, 0.68, 0.18);
  g.add(clawL);
  const clawR = new THREE.Mesh(
    new THREE.ConeGeometry(0.05, 0.28, 5),
    mawGloss,
  );
  clawR.rotation.x = Math.PI / 2;
  clawR.position.set(0.95, 0.68, 0.18);
  g.add(clawR);

  const neck = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22, 0.32, 0.38, 10),
    skin,
  );
  neck.position.set(0, 1.78, 0.02);
  g.add(neck);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), skin);
  skull.position.set(0, 1.98, 0.08);
  skull.scale.set(1.05, 0.88, 0.95);
  g.add(skull);

  const maw = new THREE.Group();
  maw.position.set(0, 1.96, 0.22);
  const nPetals = 12;
  for (let i = 0; i < nPetals; i++) {
    const petal = new THREE.Mesh(
      new THREE.ConeGeometry(0.1, 0.52, 5, 1),
      i % 4 === 0 ? mawGloss : skin,
    );
    const a = (i / nPetals) * Math.PI * 2;
    const tilt = 0.35 + (i % 3) * 0.08;
    petal.position.set(Math.cos(a) * 0.14, Math.sin(a * 2) * 0.06, 0.02);
    petal.rotation.set(
      tilt,
      a + Math.PI / 2,
      Math.PI / 2 + 0.55 + Math.sin(a) * 0.12,
    );
    maw.add(petal);
  }
  const mawVoid = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 10, 8),
    new THREE.MeshStandardMaterial({
      color: 0x050203,
      roughness: 1,
      emissive: 0x2a0008,
      emissiveIntensity: 0.9,
    }),
  );
  mawVoid.position.z = 0.12;
  maw.add(mawVoid);
  g.add(maw);

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), eyeMat);
  eyeL.position.set(-0.12, 2.02, 0.26);
  g.add(eyeL);
  const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), eyeMat);
  eyeR.position.set(0.12, 2.02, 0.26);
  g.add(eyeR);

  const thighL = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.1, 0.58, 8),
    skin,
  );
  thighL.position.set(-0.22, 0.38, 0.05);
  thighL.rotation.z = 0.12;
  thighL.rotation.x = -0.08;
  g.add(thighL);
  const thighR = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.1, 0.58, 8),
    skin,
  );
  thighR.position.set(0.22, 0.38, 0.05);
  thighR.rotation.z = -0.12;
  thighR.rotation.x = -0.08;
  g.add(thighR);

  const shinL = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.07, 0.52, 6),
    vein,
  );
  shinL.position.set(-0.24, 0.02, 0.06);
  g.add(shinL);
  const shinR = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.07, 0.52, 6),
    vein,
  );
  shinR.position.set(0.24, 0.02, 0.06);
  g.add(shinR);

  return g;
}

/**
 * TEMPORARY — set to `false` (or remove `applyDebugMonsterXRay` calls) before shipping.
 * Draws the creature without depth testing so it stays visible through walls while tuning AI / level flow.
 *
 * URL override: `?xray=1` / `?xray=0` (or `true` / `false`) toggles without editing code.
 */
export const DEBUG_MONSTER_XRAY_THROUGH_WALLS = true;

export function debugMonsterXRayQueryOverride(): boolean | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search).get("xray");
  if (q === "1" || q === "true") return true;
  if (q === "0" || q === "false") return false;
  return null;
}

export function resolveDebugMonsterXRayEnabled(): boolean {
  const o = debugMonsterXRayQueryOverride();
  if (o !== null) return o;
  return DEBUG_MONSTER_XRAY_THROUGH_WALLS;
}

const DEBUG_XRAY_RENDER_ORDER_MONSTER = 999;
const DEBUG_XRAY_RENDER_ORDER_OBJECTIVES = 997;

/** Skip depth test so debug meshes stay visible through walls; `renderOrderWhenOn` stacks vs other x-ray layers. */
export function applyDebugXRayThroughWalls(
  root: THREE.Object3D,
  enabled: boolean,
  renderOrderWhenOn = DEBUG_XRAY_RENDER_ORDER_MONSTER,
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.renderOrder = enabled ? renderOrderWhenOn : 0;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const raw of mats) {
      const m = raw as THREE.Material;
      if (!m) continue;
      m.depthTest = !enabled;
      m.depthWrite = enabled ? false : true;
      m.needsUpdate = true;
    }
  });
}

/** When `enabled`, monster meshes skip depth test (and skip depth write) and sort late so walls do not occlude them. */
export function applyDebugMonsterXRay(mesh: THREE.Object3D, enabled: boolean): void {
  applyDebugXRayThroughWalls(mesh, enabled, DEBUG_XRAY_RENDER_ORDER_MONSTER);
}

/**
 * TEMPORARY — set to `false` before shipping.
 * Key pickup mesh + exit door panel visible through walls for layout tuning.
 *
 * URL override: `?keydoorxray=1` / `?keydoorxray=0` (or `true` / `false`).
 */
export const DEBUG_KEY_DOOR_XRAY_THROUGH_WALLS = true;

export function debugKeyDoorXRayQueryOverride(): boolean | null {
  if (typeof window === "undefined") return null;
  const q = new URLSearchParams(window.location.search).get("keydoorxray");
  if (q === "1" || q === "true") return true;
  if (q === "0" || q === "false") return false;
  return null;
}

export function resolveDebugKeyDoorXRayEnabled(): boolean {
  const o = debugKeyDoorXRayQueryOverride();
  if (o !== null) return o;
  return DEBUG_KEY_DOOR_XRAY_THROUGH_WALLS;
}

export function applyDebugKeyDoorXRay(root: THREE.Object3D, enabled: boolean): void {
  applyDebugXRayThroughWalls(root, enabled, DEBUG_XRAY_RENDER_ORDER_OBJECTIVES);
}

export class Level1Monster {
  readonly mesh: THREE.Group;
  x: number;
  z: number;
  aggro = false;
  private aggroEnterEvent = false;
  /** True while the creature is actively hunting (movement + encounter audio). */
  private hasTrack = false;
  /** After the first sighting, re-acquire uses the tighter radius (hysteresis vs. lose distance). */
  private hadTrackBefore = false;
  private wanderTimer = 0;
  /** Wander goal anywhere on the level grid; path uses door waypoints between rooms. */
  private wanderGoalCx = 0;
  private wanderGoalCz = 0;
  private wanderGoalX = 0;
  private wanderGoalZ = 0;
  private path: Vec2[] = [];
  private rrtTimer = 0;
  private readonly rnd: () => number;
  /** Body yaw (radians); movement follows this direction with smooth cornering. */
  private facingYaw = 0;
  catchPhase: CatchPhase = "none";

  constructor(worldSeed: number, startX: number, startZ: number) {
    this.mesh = createMonsterMesh();
    this.x = startX;
    this.z = startZ;
    this.rnd = mulberry32((worldSeed ^ 0xbeef) >>> 0);
    this.mesh.position.set(this.x, 0, this.z);
    this.facingYaw = this.mesh.rotation.y;
    this.refreshWanderGoalAny();
    for (let k = 0; k < 12; k++) {
      const d = Math.hypot(this.wanderGoalX - this.x, this.wanderGoalZ - this.z);
      if (d > 2.8) break;
      this.refreshWanderGoalAny();
    }
  }

  /** Random point in a random room on the level. */
  private refreshWanderGoalAny(): void {
    const G = LEVEL_GRID_SIZE;
    this.wanderGoalCx = Math.min(G - 1, Math.floor(this.rnd() * G));
    this.wanderGoalCz = Math.min(G - 1, Math.floor(this.rnd() * G));
    const b = roomBoundsCell(this.wanderGoalCx, this.wanderGoalCz);
    this.wanderGoalX = b.minX + this.rnd() * (b.maxX - b.minX);
    this.wanderGoalZ = b.minZ + this.rnd() * (b.maxZ - b.minZ);
    this.wanderTimer = 0.4 + this.rnd() * 1.05;
    this.path = [];
    this.rrtTimer = 0;
  }

  private shortestYawDelta(from: number, to: number): number {
    let dy = to - from;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    return dy;
  }

  private turnToward(targetYaw: number, turnRate: number, dt: number): void {
    const dy = this.shortestYawDelta(this.facingYaw, targetYaw);
    const step = Math.sign(dy) * Math.min(Math.abs(dy), turnRate * dt);
    this.facingYaw += step;
    this.mesh.rotation.y = this.facingYaw;
  }

  /**
   * Smooth path following: rotate toward target, advance mostly along facing so corners are rounded
   * like following polyline segments instead of sliding sideways into geometry.
   */
  private smoothSteerToward(
    tx: number,
    tz: number,
    speed: number,
    dt: number,
    aabbs: readonly number[],
    turnRate: number,
    minMoveFactor = 0.12,
  ): void {
    const dx = tx - this.x;
    const dz = tz - this.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.04) return;

    const targetYaw = Math.atan2(dx, dz);
    this.turnToward(targetYaw, turnRate, dt);

    const inv = 1 / dist;
    const txd = dx * inv;
    const tzd = dz * inv;
    const fx = Math.sin(this.facingYaw);
    const fz = Math.cos(this.facingYaw);
    const align = Math.max(0, fx * txd + fz * tzd);
    const moveFactor = Math.max(minMoveFactor, align * align);
    const step = Math.min(speed * dt * moveFactor, dist);
    const mx = fx * step;
    const mz = fz * step;

    const r = resolveHorizontalMoveWithRadius(
      this.x,
      this.z,
      mx,
      mz,
      aabbs,
      MONSTER_HALF_XZ,
    );
    this.x = r.x;
    this.z = r.z;
    this.mesh.position.set(this.x, 0, this.z);
  }

  /** Direct slide (lunge only). */
  private steerTowardDirect(
    tx: number,
    tz: number,
    speed: number,
    dt: number,
    aabbs: readonly number[],
  ): void {
    const dx = tx - this.x;
    const dz = tz - this.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.08) return;
    const step = speed * dt;
    const mx = (dx / len) * step;
    const mz = (dz / len) * step;
    const r = resolveHorizontalMoveWithRadius(
      this.x,
      this.z,
      mx,
      mz,
      aabbs,
      MONSTER_HALF_XZ,
    );
    this.x = r.x;
    this.z = r.z;
    this.mesh.position.set(this.x, 0, this.z);
    this.facingYaw = Math.atan2(dx, dz);
    this.mesh.rotation.y = this.facingYaw;
  }

  private prunePathStart(): void {
    while (this.path.length >= 2) {
      const p0 = this.path[0]!;
      if (Math.hypot(p0.x - this.x, p0.z - this.z) < 0.35) {
        this.path.shift();
        continue;
      }
      break;
    }
  }

  update(
    dt: number,
    playerX: number,
    playerZ: number,
    aabbs: readonly number[],
  ): { dist: number; playerCaught: boolean; moveDist: number } {
    const prevX = this.x;
    const prevZ = this.z;

    if (this.catchPhase === "done") {
      return {
        dist: Math.hypot(playerX - this.x, playerZ - this.z),
        playerCaught: true,
        moveDist: 0,
      };
    }

    const dx = playerX - this.x;
    const dz = playerZ - this.z;
    const dist = Math.hypot(dx, dz);

    if (this.catchPhase === "lunge") {
      this.steerTowardDirect(playerX, playerZ, LUNGE_SPEED, dt, aabbs);
      const d = Math.hypot(playerX - this.x, playerZ - this.z);
      if (d < HIT_DIST) {
        this.catchPhase = "done";
        return { dist: d, playerCaught: true, moveDist: Math.hypot(this.x - prevX, this.z - prevZ) };
      }
      return {
        dist: d,
        playerCaught: false,
        moveDist: Math.hypot(this.x - prevX, this.z - prevZ),
      };
    }

    if (this.catchPhase === "turn") {
      return { dist, playerCaught: false, moveDist: 0 };
    }

    const mCell = Level1World.cellFromWorld(this.x, this.z);
    const pCell = Level1World.cellFromWorld(playerX, playerZ);

    if (!this.hasTrack) {
      const acquire = this.hadTrackBefore ? TRACK_ACQUIRE_AFTER_LOSS : TRACK_ACQUIRE_INITIAL;
      if (dist < acquire) {
        this.hasTrack = true;
        this.aggroEnterEvent = true;
        this.hadTrackBefore = true;
      }
    } else if (dist >= TRACK_LOSE_DISTANCE) {
      this.hasTrack = false;
      this.aggro = false;
      this.path = [];
      this.onDeaggro?.();
      this.refreshWanderGoalAny();
    }
    this.aggro = this.hasTrack;

    if (this.hasTrack) {
      if (dist < CATCH_START_DIST && this.catchPhase === "none") {
        this.catchPhase = "turn";
        return {
          dist,
          playerCaught: false,
          moveDist: Math.hypot(this.x - prevX, this.z - prevZ),
        };
      }

      if (mCell.cx === pCell.cx && mCell.cz === pCell.cz) {
        this.rrtTimer -= dt;
        if (this.rrtTimer <= 0 || this.path.length < 2) {
          this.rrtTimer = RRT_REPLAN;
          const obs = collisionXZRects(aabbs, 0.1, 3.15);
          const b = roomBoundsCell(mCell.cx, mCell.cz);
          this.path = planRRTStarPath(
            { x: this.x, z: this.z },
            { x: playerX, z: playerZ },
            obs,
            b,
            MONSTER_HALF_XZ,
            {
              maxIter: 560,
              step: 1.02,
              goalBias: 0.16,
              goalReach: 1.45,
              clearanceMargin: 0.38,
              rewireR: 3.1,
            },
          );
        }
        this.prunePathStart();

        let tx = playerX;
        let tz = playerZ;
        if (this.path.length >= 2) {
          const wp = this.path[1]!;
          tx = wp.x;
          tz = wp.z;
          if (Math.hypot(tx - this.x, tz - this.z) < WAYPOINT_REACH) {
            this.path.shift();
            this.prunePathStart();
            if (this.path.length >= 2) {
              tx = this.path[1]!.x;
              tz = this.path[1]!.z;
            } else {
              tx = playerX;
              tz = playerZ;
            }
          }
        }
        this.smoothSteerToward(tx, tz, CHASE_SPEED, dt, aabbs, TURN_RATE_CHASE, 0.4);
      } else {
        const txz = chaseCrossRoomSteerTarget(this.x, this.z, playerX, playerZ);
        const dT = Math.hypot(txz.x - this.x, txz.z - this.z);
        if (dT < 2.75) {
          this.steerTowardDirect(txz.x, txz.z, CHASE_SPEED, dt, aabbs);
        } else {
          this.smoothSteerToward(
            txz.x,
            txz.z,
            CHASE_SPEED,
            dt,
            aabbs,
            TURN_RATE_CHASE,
            0.42,
          );
        }
      }
    }

    if (!this.hasTrack) {
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        this.refreshWanderGoalAny();
      }

      const wgCx = this.wanderGoalCx;
      const wgCz = this.wanderGoalCz;
      const inGoalRoom = mCell.cx === wgCx && mCell.cz === wgCz;

      if (!inGoalRoom) {
        this.path = [];
        this.rrtTimer = 0;
        const door = crossGridDoorTargetToCell(this.x, this.z, wgCx, wgCz);
        const txz =
          Math.hypot(door.x - this.x, door.z - this.z) < 2.15
            ? penetrateThroughDoor(door, this.wanderGoalX, this.wanderGoalZ, 1.28)
            : door;
        const dT = Math.hypot(txz.x - this.x, txz.z - this.z);
        if (dT < 2.35) {
          this.steerTowardDirect(txz.x, txz.z, WANDER_SPEED, dt, aabbs);
        } else {
          this.smoothSteerToward(txz.x, txz.z, WANDER_SPEED, dt, aabbs, TURN_RATE_WANDER, 0.32);
        }
      } else {
        const gdx = this.wanderGoalX - this.x;
        const gdz = this.wanderGoalZ - this.z;
        if (Math.hypot(gdx, gdz) < 1.15) {
          this.refreshWanderGoalAny();
        }

        this.rrtTimer -= dt;
        if (this.rrtTimer <= 0 || this.path.length < 2) {
          this.rrtTimer = RRT_REPLAN;
          const obs = collisionXZRects(aabbs, 0.1, 3.15);
          const b = roomBoundsCell(mCell.cx, mCell.cz);
          this.path = planRRTStarPath(
            { x: this.x, z: this.z },
            { x: this.wanderGoalX, z: this.wanderGoalZ },
            obs,
            b,
            MONSTER_HALF_XZ,
            {
              maxIter: 420,
              step: 0.95,
              goalBias: 0.22,
              goalReach: 1.35,
              clearanceMargin: 0.38,
              rewireR: 3.1,
            },
          );
          if (this.path.length < 2) {
            this.refreshWanderGoalAny();
          }
        }
        this.prunePathStart();

        let tx = this.wanderGoalX;
        let tz = this.wanderGoalZ;
        if (this.path.length >= 2) {
          const wp = this.path[1]!;
          tx = wp.x;
          tz = wp.z;
          if (Math.hypot(tx - this.x, tz - this.z) < WAYPOINT_REACH) {
            this.path.shift();
            this.prunePathStart();
            if (this.path.length >= 2) {
              tx = this.path[1]!.x;
              tz = this.path[1]!.z;
            } else {
              tx = this.wanderGoalX;
              tz = this.wanderGoalZ;
            }
          }
        }
        this.smoothSteerToward(tx, tz, WANDER_SPEED, dt, aabbs, TURN_RATE_WANDER, 0.28);
      }
    }

    return {
      dist,
      playerCaught: false,
      moveDist: Math.hypot(this.x - prevX, this.z - prevZ),
    };
  }

  onDeaggro?: () => void;

  consumeAggroEnter(): boolean {
    if (!this.aggroEnterEvent) return false;
    this.aggroEnterEvent = false;
    return true;
  }

  beginLunge(): void {
    this.catchPhase = "lunge";
  }
}
