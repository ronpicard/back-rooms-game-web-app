import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  bodiesLineOfSightClearXZ,
  PLAYER_HALF_XZ,
  resolveHorizontalMoveWithRadius,
} from "./collision";
import { CHUNK_SIZE, WALL_HEIGHT } from "./chunkBuilder";
import { planRRTStarPath, type Rect2, type Vec2 } from "./rrtStar";
import {
  Level1World,
  LEVEL_EXIT_CX,
  LEVEL_EXIT_CZ,
  LEVEL_GRID_SIZE,
} from "./Level1World";

/** Collision radius in XZ; sized for corridors and door gaps (see `DOOR_WIDTH` in chunkBuilder). */
export const MONSTER_HALF_XZ = 0.48;

/** Vertical stretch after uniform XZ fit; keep near 1 so height stays under `WALL_HEIGHT`. */
const MONSTER_SCALE_Y = 1.2;

/** Gap between creature AABB top and room ceiling (`WALL_HEIGHT`). */
const MONSTER_CEILING_CLEARANCE = 0.26;

/** Extra yaw (radians) applied to the GLB root if the rig faces the wrong axis. */
const MONSTER_GLTF_YAW_OFFSET = 0;

let cachedEyeGlowTexture: THREE.CanvasTexture | null = null;

function getEyeGlowParticleTexture(): THREE.CanvasTexture {
  if (cachedEyeGlowTexture) return cachedEyeGlowTexture;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d")!;
  const grd = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.2, "rgba(255,200,120,0.65)");
  grd.addColorStop(1, "rgba(255,60,20,0)");
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cachedEyeGlowTexture = t;
  return t;
}

export type Level1MonsterGltfTemplate = {
  /** Scaled, grounded, styled scene root — clone per spawn with `SkeletonUtils.clone`. */
  prototype: THREE.Object3D;
  clips: THREE.AnimationClip[];
};

function pickAnimationClip(
  clips: THREE.AnimationClip[],
  keywords: string[],
): THREE.AnimationClip | null {
  for (const kw of keywords) {
    const k = kw.toLowerCase();
    const hit = clips.find((c) => c.name.toLowerCase().includes(k));
    if (hit) return hit;
  }
  return null;
}

/** Bundled `UserMonster.glb`: single atlas-style materials — push matte black + faint red in albedo for eyes/teeth read. */
function stylizeUserMonsterMaterials(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    obj.frustumCulled = false;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const raw of mats) {
      if (raw instanceof THREE.MeshStandardMaterial || raw instanceof THREE.MeshPhysicalMaterial) {
        raw.color.multiplyScalar(0.22);
        raw.color.r = Math.min(1, raw.color.r * 1.35);
        raw.emissive.setHex(0x080202);
        raw.emissiveIntensity = 0.045;
        raw.metalness = Math.min(1, raw.metalness * 0.35 + 0.04);
        raw.roughness = Math.min(1, raw.roughness * 0.92 + 0.05);
      }
    }
  });
}

function fitMonsterPrototype(root: THREE.Object3D, halfXZ: number): void {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const maxXZ = Math.max(size.x, size.z, 1e-3);
  const s = (halfXZ * 2) / maxXZ;
  root.scale.multiplyScalar(s);
  root.rotation.y += MONSTER_GLTF_YAW_OFFSET;
  root.updateMatrixWorld(true);
  const grounded = new THREE.Box3().setFromObject(root);
  root.position.y -= grounded.min.y;
}

function applyMonsterVerticalStretch(root: THREE.Object3D, yMul: number): void {
  if (yMul <= 1.001) return;
  root.scale.y *= yMul;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  root.position.y -= box.min.y;
}

/** If bind-pose bounds under-estimate height, uniform scale down so the mesh fits under the ceiling. */
function clampMonsterPrototypeToCeiling(root: THREE.Object3D): void {
  const maxH = WALL_HEIGHT - MONSTER_CEILING_CLEARANCE;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const h = box.getSize(new THREE.Vector3()).y;
  if (h <= maxH - 1e-4) return;
  const f = maxH / h;
  root.scale.multiplyScalar(f);
  root.updateMatrixWorld(true);
  const g = new THREE.Box3().setFromObject(root);
  root.position.y -= g.min.y;
}

/** Animated skinned meshes use bind-pose bounds; keep visible when limbs extend past AABB. */
function disableMonsterFrustumCull(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.frustumCulled = false;
  });
}

/**
 * Best-effort head / eye rig pick for ember placement (Mixamo, CC, custom names).
 * Returns null for non-skinned procedural meshes.
 */
function findHeadLikeBone(root: THREE.Object3D): THREE.Bone | null {
  const scored: { bone: THREE.Bone; score: number }[] = [];
  root.traverse((o) => {
    if (!(o instanceof THREE.Bone)) return;
    const n = o.name.toLowerCase();
    let score = 0;
    if (
      (n.includes("head") || n.endsWith("_head")) &&
      !n.includes("tail") &&
      !n.includes("hair") &&
      !n.includes("helmet")
    ) {
      score = 100;
    } else if (
      n.includes("eye") &&
      (n.includes("l") || n.includes("r") || n.includes("left") || n.includes("right") || /\beye\d/.test(n))
    ) {
      score = 98;
    } else if (n.includes("face") || n.includes("skull")) {
      score = 92;
    } else if (n.includes("neck") && !n.includes("lower")) {
      score = 45;
    } else if (n.includes("spine3") || n.includes("spine_3") || n.includes("spine.003")) {
      score = 38;
    } else if (n.includes("spine2") || n.includes("spine_2") || n.includes("spine.002")) {
      score = 32;
    } else if (n.includes("chest") || n.includes("upperchest") || n.includes("clavicle")) {
      score = 28;
    }
    if (score > 0) scored.push({ bone: o, score });
  });
  if (scored.length === 0) return null;
  scored.sort((a, b) => b.score - a.score);
  return scored[0]!.bone;
}

/**
 * Loads `public/models/UserMonster.glb` (user-supplied from `~/Downloads/monsterglb/source/monster.glb`).
 * Strips common prop nodes if present; expects at least one locomotion-friendly clip (e.g. Walk).
 */
export async function loadLevel1MonsterGltfTemplate(): Promise<Level1MonsterGltfTemplate | null> {
  const base = import.meta.env.BASE_URL;
  const url = `${base}models/UserMonster.glb`.replace(/([^:]\/)\/+/g, "$1");
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  if (!gltf.animations.length) return null;
  const root = gltf.scene;
  root.getObjectByName("Trident")?.removeFromParent();
  stylizeUserMonsterMaterials(root);
  fitMonsterPrototype(root, MONSTER_HALF_XZ);
  applyMonsterVerticalStretch(root, MONSTER_SCALE_Y);
  clampMonsterPrototypeToCeiling(root);
  return { prototype: root, clips: gltf.animations };
}
const WANDER_SPEED = 2.48;
const CHASE_SPEED = 4.25;
const LUNGE_SPEED = 6.85;
const TURN_RATE_CHASE = 5.85;
const TURN_RATE_WANDER = 5.05;

/**
 * Hunt / pathfinding: after it spots you it chases across the whole level until escape or catch.
 * Idle wander stays in the exit sector and its door-connected neighbors.
 */
/** Torso band for horizontal LOS through doorways (not through full ceiling). */
const LOS_BODY_Y_MIN = 0.18;
const LOS_BODY_Y_MAX = Math.min(3.02, WALL_HEIGHT - 0.42);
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

  const proceduralFitHalf = 0.34;
  g.scale.setScalar(MONSTER_HALF_XZ / proceduralFitHalf);
  g.scale.y *= MONSTER_SCALE_Y;
  g.updateMatrixWorld(true);
  const procBox = new THREE.Box3().setFromObject(g);
  g.position.y -= procBox.min.y;
  return g;
}

/**
 * When true, creature ignores depth (visible through walls). Off for normal play.
 * URL override: `?xray=1` / `?xray=0` (or `true` / `false`).
 */
export const DEBUG_MONSTER_XRAY_THROUGH_WALLS = false;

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
 * When true, key / exit door / infill render through walls for layout tuning. Off for normal play.
 * URL override: `?keydoorxray=1` / `?keydoorxray=0` (or `true` / `false`).
 */
export const DEBUG_KEY_DOOR_XRAY_THROUGH_WALLS = false;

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
  private mixer: THREE.AnimationMixer | null = null;
  private animIdle: THREE.AnimationAction | null = null;
  private animWalk: THREE.AnimationAction | null = null;
  private animRun: THREE.AnimationAction | null = null;
  /** Skinned body or procedural group — used for head bbox + eye anchor. */
  private bodyRoot!: THREE.Object3D;
  private eyeParticlePoints: THREE.Points | null = null;
  private eyeParticlePos!: Float32Array;
  private eyeParticleMat: THREE.PointsMaterial | null = null;
  private eyeEmitPhase = 0;
  /** Lazy: `undefined` = not resolved, `null` = no rig bones (use bbox fallback). */
  private headLikeBoneCache: THREE.Bone | null | undefined = undefined;
  private readonly eyeWorldScratch = new THREE.Vector3();
  private readonly eyeLocalScratch = new THREE.Vector3();
  private aggroEnterEvent = false;
  /** True while the creature is actively hunting (movement + encounter audio). */
  private hasTrack = false;
  private wanderTimer = 0;
  /** Wander goal limited to exit room + orthogonally adjacent sectors. */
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

  constructor(
    worldSeed: number,
    startX: number,
    startZ: number,
    gltfTemplate: Level1MonsterGltfTemplate | null = null,
  ) {
    if (gltfTemplate) {
      this.mesh = new THREE.Group();
      this.mesh.name = "level1-monster";
      const body = cloneSkinned(gltfTemplate.prototype);
      this.bodyRoot = body;
      this.mesh.add(body);
      this.mixer = new THREE.AnimationMixer(this.mesh);
      const clips = gltfTemplate.clips;
      const walkC =
        pickAnimationClip(clips, ["walking", "walk"]) ??
        pickAnimationClip(clips, ["run", "running"]) ??
        clips[0]!;
      const idleC =
        pickAnimationClip(clips, ["idle", "stand", "behind", "monitor"]) ?? walkC;
      const runC = pickAnimationClip(clips, ["running", "run", "sprint"]) ?? walkC;
      this.animIdle = this.mixer.clipAction(idleC);
      this.animWalk = walkC !== idleC ? this.mixer.clipAction(walkC) : null;
      this.animRun = runC !== walkC ? this.mixer.clipAction(runC) : null;
      this.animIdle.play();
      this.animWalk?.play();
      this.animRun?.play();
    } else {
      this.mesh = createMonsterMesh();
      this.bodyRoot = this.mesh;
    }
    this.x = startX;
    this.z = startZ;
    this.rnd = mulberry32((worldSeed ^ 0xbeef) >>> 0);
    disableMonsterFrustumCull(this.mesh);
    this.initEyeParticle();
    this.mesh.position.set(this.x, 0, this.z);
    this.facingYaw = this.mesh.rotation.y;
    this.refreshWanderGoalAny();
    for (let k = 0; k < 12; k++) {
      const d = Math.hypot(this.wanderGoalX - this.x, this.wanderGoalZ - this.z);
      if (d > 2.8) break;
      this.refreshWanderGoalAny();
    }
  }

  private exitVicinityCells(): { cx: number; cz: number }[] {
    const G = LEVEL_GRID_SIZE;
    const ec = LEVEL_EXIT_CX;
    const ez = LEVEL_EXIT_CZ;
    const out: { cx: number; cz: number }[] = [];
    const add = (cx: number, cz: number) => {
      if (cx >= 0 && cx < G && cz >= 0 && cz < G) out.push({ cx, cz });
    };
    add(ec, ez);
    add(ec - 1, ez);
    add(ec + 1, ez);
    add(ec, ez - 1);
    add(ec, ez + 1);
    return out;
  }

  /** Random point in the exit room or a room that shares a door with it. */
  private refreshWanderGoalAny(): void {
    const cells = this.exitVicinityCells();
    const pick = cells[Math.floor(this.rnd() * cells.length)]!;
    this.wanderGoalCx = pick.cx;
    this.wanderGoalCz = pick.cz;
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

  /** Single additive particle at the upper face (eye line), drifting slightly forward — ember from the eyes. */
  private initEyeParticle(): void {
    const pos = new Float32Array(3);
    pos[0] = 0;
    pos[1] = 1.35;
    pos[2] = 0.12;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: getEyeGlowParticleTexture(),
      color: new THREE.Color(0xffaa66),
      size: 0.16,
      transparent: true,
      opacity: 0.92,
      alphaTest: 0.02,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    });
    const pts = new THREE.Points(geo, mat);
    pts.name = "monster-eye-ember";
    pts.frustumCulled = false;
    pts.renderOrder = 4;
    this.mesh.add(pts);
    this.eyeParticlePoints = pts;
    this.eyeParticlePos = pos;
    this.eyeParticleMat = mat;
  }

  private tickEyeParticle(dt: number): void {
    const pts = this.eyeParticlePoints;
    const mat = this.eyeParticleMat;
    if (!pts || !mat) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      pts.visible = false;
      return;
    }
    pts.visible = true;
    if (this.headLikeBoneCache === undefined) {
      this.headLikeBoneCache = findHeadLikeBone(this.bodyRoot);
    }
    this.bodyRoot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.bodyRoot);
    const h = Math.max(1e-4, box.max.y - box.min.y);
    const fx = Math.sin(this.facingYaw);
    const fz = Math.cos(this.facingYaw);
    const forward = 0.11;
    this.eyeEmitPhase += dt * 4.6;
    const puff = 0.035 + 0.065 * (0.5 + 0.5 * Math.sin(this.eyeEmitPhase));

    let wx: number;
    let wy: number;
    let wz: number;
    const bone = this.headLikeBoneCache;
    if (bone) {
      bone.getWorldPosition(this.eyeWorldScratch);
      wx = this.eyeWorldScratch.x;
      wy = this.eyeWorldScratch.y;
      wz = this.eyeWorldScratch.z;
      const bn = bone.name.toLowerCase();
      const isHeadOrEye =
        (bn.includes("head") && !bn.includes("tail")) ||
        bn.includes("eye") ||
        bn.includes("face") ||
        bn.includes("skull");
      if (isHeadOrEye) {
        wy += Math.min(0.1, h * 0.045);
      } else {
        wy += Math.min(0.48, h * 0.32);
      }
    } else {
      wx = (box.min.x + box.max.x) * 0.5;
      wz = (box.min.z + box.max.z) * 0.5;
      wy = box.min.y + h * 0.945;
    }

    this.eyeWorldScratch.set(
      wx + fx * (forward + puff),
      wy + 0.012 * Math.sin(this.eyeEmitPhase * 1.4),
      wz + fz * (forward + puff),
    );
    this.mesh.worldToLocal(this.eyeLocalScratch.copy(this.eyeWorldScratch));
    this.eyeParticlePos[0] = this.eyeLocalScratch.x;
    this.eyeParticlePos[1] = this.eyeLocalScratch.y;
    this.eyeParticlePos[2] = this.eyeLocalScratch.z;
    pts.geometry.attributes.position.needsUpdate = true;
    const flicker = 0.72 + 0.28 * Math.sin(this.eyeEmitPhase * 1.7);
    mat.opacity = 0.78 * flicker;
    mat.size = 0.13 + 0.05 * flicker;
  }

  private tickMonsterVisual(dt: number, prevX: number, prevZ: number): void {
    if (!this.mixer) return;
    this.mixer.update(dt);
    const moveDist = Math.hypot(this.x - prevX, this.z - prevZ);
    let idleW = 0;
    let walkW = 0;
    let runW = 0;
    if (moveDist <= 0.012) {
      idleW = 1;
    } else if (this.aggro && this.animRun) {
      runW = 1;
    } else if (this.animWalk) {
      walkW = 1;
    } else if (this.animRun) {
      runW = 1;
    } else {
      idleW = 1;
    }
    this.animIdle?.setEffectiveWeight(idleW);
    this.animWalk?.setEffectiveWeight(walkW);
    this.animRun?.setEffectiveWeight(runW);
    if (this.animWalk) {
      const chaseNoRunClip = this.aggro && !this.animRun;
      this.animWalk.timeScale = chaseNoRunClip && walkW > 0 ? 1.58 : 1;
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
    try {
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
      const canSee = bodiesLineOfSightClearXZ(
        this.x,
        this.z,
        playerX,
        playerZ,
        aabbs,
        LOS_BODY_Y_MIN,
        LOS_BODY_Y_MAX,
        MONSTER_HALF_XZ,
        PLAYER_HALF_XZ,
      );
      if (canSee) {
        this.hasTrack = true;
        this.aggroEnterEvent = true;
      }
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
    } finally {
      this.tickMonsterVisual(dt, prevX, prevZ);
      this.tickEyeParticle(dt);
    }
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
