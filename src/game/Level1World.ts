import * as THREE from "three";
import type { BackroomsMaterials } from "./materials";
import {
  applyCeilingGlobalBlackout,
  applyMonsterRoomCeilingStrobe,
  applyRoarIntroLightChaos,
  buildChunkGroup,
  chunkRngSeed,
  disposeChunkGroup,
  restoreCeilingMonsterStrobeTargetsToRest,
  updateCeilingLightAnimations,
  CHUNK_SIZE,
  DOOR_WIDTH,
  TRIM_H,
  WALL_HEIGHT,
  WALL_T,
  type CorridorWallMask,
} from "./chunkBuilder";
import { updateCeilingFanAnimations } from "./ceilingFans";
import { syncCeilingLightGlow } from "./ceilingLightGlow";
import type { DeskPhoneRecord } from "./deskPhoneRing";
import type { DeskStaticMonitorRecord } from "./deskMonitorStatic";
import type { ThoughtProbe } from "./thoughtOverlay";

function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

/** Level 1 is a square grid of this many chunks per side (total rooms = size²). */
export const LEVEL_GRID_SIZE = 5;

/** Player starts in this chunk (south-west corner of the map). */
export const LEVEL_SPAWN_CX = 0;
export const LEVEL_SPAWN_CZ = 0;

/** Exit doorway and monster start live in this chunk (north-east corner). */
export const LEVEL_EXIT_CX = LEVEL_GRID_SIZE - 1;
export const LEVEL_EXIT_CZ = LEVEL_GRID_SIZE - 1;

/** Change this to reshuffle furniture, key room, etc. Layout stays fixed for a given seed. */
export const LEVEL_LAYOUT_SEED = 0x5eedface;

/**
 * Final exit door — residential scale, centered in the south wall opening (corridors use wider `DOOR_WIDTH`).
 */
export const LEVEL_EXIT_DOOR_WIDTH = 0.94;
export const LEVEL_EXIT_DOOR_HEIGHT = 2.07;

export type Level1Derived = {
  keyCx: number;
  keyCz: number;
  keyWorld: THREE.Vector3;
  exitMin: THREE.Vector3;
  exitMax: THREE.Vector3;
};

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function deriveLevel1Params(layoutSeed: number): Level1Derived {
  const rnd = mulberry32((layoutSeed ^ 0x4b455921) >>> 0);
  const G = LEVEL_GRID_SIZE;
  const cells: { cx: number; cz: number }[] = [];
  for (let cx = 0; cx < G; cx++) {
    for (let cz = 0; cz < G; cz++) {
      const spawn = cx === LEVEL_SPAWN_CX && cz === LEVEL_SPAWN_CZ;
      const exitCorner = cx === LEVEL_EXIT_CX && cz === LEVEL_EXIT_CZ;
      if (!spawn && !exitCorner) cells.push({ cx, cz });
    }
  }
  const pick = cells[Math.floor(rnd() * cells.length)]!;
  const keyCx = pick.cx;
  const keyCz = pick.cz;
  const keyWorld = new THREE.Vector3(
    keyCx * CHUNK_SIZE + CHUNK_SIZE * 0.5,
    1.45,
    keyCz * CHUNK_SIZE + CHUNK_SIZE * 0.5,
  );
  const pad = 1.85;
  const exitCenterX = LEVEL_EXIT_CX * CHUNK_SIZE + CHUNK_SIZE * 0.5;
  const southEdgeZ = (LEVEL_EXIT_CZ + 1) * CHUNK_SIZE;
  /**
   * Win volume: include a slice just *inside* the south doorway so stepping through the
   * unlocked exit (especially on touch / diagonal moves) still registers before the next frame.
   */
  const exitMin = new THREE.Vector3(exitCenterX - pad, 0, southEdgeZ - 0.55);
  const exitMax = new THREE.Vector3(
    exitCenterX + pad,
    WALL_HEIGHT,
    southEdgeZ + CHUNK_SIZE * 0.52,
  );
  return { keyCx, keyCz, keyWorld, exitMin, exitMax };
}

/**
 * Outer walls closed; interior doorways connect adjacent cells.
 * The exit cell has an opening on the south (+Z) outer edge into the win trigger zone.
 */
export function level1GridWallMask(cx: number, cz: number): CorridorWallMask {
  const G = LEVEL_GRID_SIZE;
  const last = G - 1;
  return {
    openNorth: cz > 0,
    openSouth: cz < last || (cx === last && cz === last),
    openWest: cx > 0,
    openEast: cx < last,
  };
}

/**
 * Wallpaper infill beside / above the narrow exit door (inside the wide corridor cutout).
 * Chunk collision only has jambs at the outer edges of `DOOR_WIDTH`, so these panels need
 * explicit solids or the player walks through visible wall.
 */
export function level1ExitSouthInfillCollisionAABBs(): number[] {
  const S = CHUNK_SIZE;
  const D = DOOR_WIDTH;
  const T = WALL_T;
  const mid = S * 0.5;
  const halfDoor = D * 0.5;
  const wallH = WALL_HEIGHT - TRIM_H;
  const northLenA = Math.max(0.05, mid - halfDoor - T);
  const northLenB = Math.max(0.05, mid - halfDoor - T);

  const dw = LEVEL_EXIT_DOOR_WIDTH;
  const dh = LEVEL_EXIT_DOOR_HEIGHT;
  const gapLeft = northLenA;
  const gapRight = S - northLenB;
  const doorLeft = mid - dw * 0.5;
  const doorRight = mid + dw * 0.5;

  const zCenter = S - T - 0.022;
  const slabD = 0.04;
  const halfSlabZ = slabD * 0.5;

  const ox = LEVEL_EXIT_CX * S;
  const oz = LEVEL_EXIT_CZ * S;

  const minYWall = TRIM_H;
  const maxYWall = TRIM_H + wallH;

  const out: number[] = [];

  const wLeft = doorLeft - gapLeft;
  if (wLeft > 0.04) {
    const cx = gapLeft + wLeft * 0.5;
    const hx = wLeft * 0.5;
    out.push(
      ox + cx - hx,
      minYWall,
      oz + zCenter - halfSlabZ,
      ox + cx + hx,
      maxYWall,
      oz + zCenter + halfSlabZ,
    );
  }

  const wRight = gapRight - doorRight;
  if (wRight > 0.04) {
    const cx = doorRight + wRight * 0.5;
    const hx = wRight * 0.5;
    out.push(
      ox + cx - hx,
      minYWall,
      oz + zCenter - halfSlabZ,
      ox + cx + hx,
      maxYWall,
      oz + zCenter + halfSlabZ,
    );
  }

  const topH = WALL_HEIGHT - dh;
  if (topH > 0.04) {
    const gapW = gapRight - gapLeft;
    out.push(
      ox + mid - gapW * 0.5,
      dh,
      oz + zCenter - halfSlabZ,
      ox + mid + gapW * 0.5,
      WALL_HEIGHT,
      oz + zCenter + halfSlabZ,
    );
  }

  return out;
}

/** Flat AABB (minX,minY,minZ,maxX,maxY,maxZ) blocking the exit doorway until the key is used. */
export function level1ExitDoorCollisionAABBs(): number[] {
  const S = CHUNK_SIZE;
  const W = LEVEL_EXIT_DOOR_WIDTH;
  const mid = S * 0.5;
  const ox = LEVEL_EXIT_CX * S;
  const oz = LEVEL_EXIT_CZ * S;
  const cx = ox + mid;
  const southZ = oz + S;
  const thick = 0.22;
  const halfW = W * 0.5;
  const minX = cx - halfW;
  const maxX = cx + halfW;
  const minZ = southZ - thick;
  const maxZ = southZ - 0.02;
  const minY = 0.08;
  const maxY = Math.min(2.85, LEVEL_EXIT_DOOR_HEIGHT + 0.35);
  return [minX, minY, minZ, maxX, maxY, maxZ];
}

/** Hinge on west side of exit doorway (world space); door panel swings toward +X/+Z when opened. */
export function level1ExitDoorPivotPosition(out: THREE.Vector3): void {
  const S = CHUNK_SIZE;
  const W = LEVEL_EXIT_DOOR_WIDTH;
  const mid = S * 0.5;
  const ox = LEVEL_EXIT_CX * S;
  const oz = LEVEL_EXIT_CZ * S;
  const southZ = oz + S;
  /* Flush with narrow opening (mid ± W/2); any +X inset here left a visible slit on the jamb side. */
  out.set(ox + mid - W * 0.5, 0, southZ - 0.16);
}

export class Level1World {
  private readonly active = new Map<string, THREE.Group>();
  private readonly collisionScratch: number[] = [];
  private readonly ceilingFanPosScratch: number[] = [];
  private readonly thoughtProbeScratch: ThoughtProbe[] = [];
  private readonly deskPhoneScratch: DeskPhoneRecord[] = [];
  private readonly deskStaticMonitorScratch: DeskStaticMonitorRecord[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    mats: BackroomsMaterials,
    public readonly layoutSeed: number,
    public readonly derived: Level1Derived,
  ) {
    const G = LEVEL_GRID_SIZE;
    for (let cx = 0; cx < G; cx++) {
      for (let cz = 0; cz < G; cz++) {
        const id = chunkKey(cx, cz);
        const g = buildChunkGroup(cx, cz, mats, layoutSeed, level1GridWallMask(cx, cz));
        this.scene.add(g);
        this.active.set(id, g);
      }
    }
  }

  static spawnPosition(out: THREE.Vector3): void {
    const S = CHUNK_SIZE;
    out.set(
      LEVEL_SPAWN_CX * S + S * 0.32,
      1.62,
      LEVEL_SPAWN_CZ * S + S * 0.32,
    );
  }

  /**
   * Yaw toward the east exit of the spawn room (doorway into chunk 1,0).
   * Same atan2(dx, dz) convention as scripted looks (e.g. monster catch).
   */
  static applySpawnCameraRotation(camera: THREE.Object3D): void {
    const S = CHUNK_SIZE;
    const ox = LEVEL_SPAWN_CX * S;
    const oz = LEVEL_SPAWN_CZ * S;
    const px = ox + S * 0.32;
    const pz = oz + S * 0.32;
    const tx = ox + S - 0.22;
    const tz = oz + S * 0.5;
    camera.rotation.order = "YXZ";
    let yaw = Math.atan2(tx - px, tz - pz) + Math.PI;
    while (yaw > Math.PI) yaw -= Math.PI * 2;
    while (yaw < -Math.PI) yaw += Math.PI * 2;
    camera.rotation.set(0, yaw, 0);
  }

  static monsterStart(out: THREE.Vector3): void {
    const S = CHUNK_SIZE;
    out.set(
      LEVEL_EXIT_CX * S + S * 0.68,
      0,
      LEVEL_EXIT_CZ * S + S * 0.68,
    );
  }

  static cellFromWorld(worldX: number, worldZ: number): { cx: number; cz: number } {
    return {
      cx: Math.floor(worldX / CHUNK_SIZE),
      cz: Math.floor(worldZ / CHUNK_SIZE),
    };
  }

  update(_worldX: number, _worldZ: number): void {
    /* All chunks stay loaded. */
  }

  dispose(): void {
    for (const [, group] of this.active) {
      this.scene.remove(group);
      disposeChunkGroup(group);
    }
    this.active.clear();
  }

  get loadedChunkCount(): number {
    return this.active.size;
  }

  /** After intro roar light chaos, snap fixture materials back to their built-in defaults. */
  restoreCeilingAfterIntroRoarFlicker(): void {
    for (const g of this.active.values()) {
      restoreCeilingMonsterStrobeTargetsToRest(g);
    }
  }

  /**
   * @param monsterWorldX / monsterWorldZ — when set, that room’s ceiling panels strobe; others use normal horror / roar flicker.
   * @param globalLightsBlackout — after the key event, all sectors go dark except the monster’s room (still strobes).
   */
  updateCeilingAnimations(
    timeSec: number,
    roarFlickerAllChunks = false,
    monsterWorldX: number | null = null,
    monsterWorldZ: number | null = null,
    globalLightsBlackout = false,
  ): void {
    let mcx = -999;
    let mcz = -999;
    if (
      monsterWorldX !== null &&
      monsterWorldZ !== null &&
      Number.isFinite(monsterWorldX) &&
      Number.isFinite(monsterWorldZ)
    ) {
      const c = Level1World.cellFromWorld(monsterWorldX, monsterWorldZ);
      mcx = c.cx;
      mcz = c.cz;
    }

    if (roarFlickerAllChunks) {
      for (const g of this.active.values()) {
        const ch = g.userData.chunk as { cx: number; cz: number };
        const seed = chunkRngSeed(ch.cx, ch.cz, this.layoutSeed);
        applyRoarIntroLightChaos(g, timeSec, seed);
        syncCeilingLightGlow(g);
        updateCeilingFanAnimations(g, timeSec);
      }
      return;
    }

    if (globalLightsBlackout) {
      for (const g of this.active.values()) {
        const ch = g.userData.chunk as { cx: number; cz: number };
        const monsterHere = mcx >= 0 && ch.cx === mcx && ch.cz === mcz;
        if (monsterHere) {
          const seed = chunkRngSeed(ch.cx, ch.cz, this.layoutSeed);
          applyMonsterRoomCeilingStrobe(g, timeSec, seed);
        } else {
          applyCeilingGlobalBlackout(g);
        }
        syncCeilingLightGlow(g);
        updateCeilingFanAnimations(g, timeSec);
      }
      return;
    }

    for (const g of this.active.values()) {
      const ch = g.userData.chunk as { cx: number; cz: number };
      if (mcx >= 0 && ch.cx === mcx && ch.cz === mcz) {
        const seed = chunkRngSeed(ch.cx, ch.cz, this.layoutSeed);
        applyMonsterRoomCeilingStrobe(g, timeSec, seed);
      } else {
        updateCeilingLightAnimations(g, timeSec, false);
      }
      syncCeilingLightGlow(g);
      updateCeilingFanAnimations(g, timeSec);
    }
  }

  syncFrameDerivedCaches(): void {
    this.ceilingFanPosScratch.length = 0;
    this.thoughtProbeScratch.length = 0;
    this.deskPhoneScratch.length = 0;
    this.deskStaticMonitorScratch.length = 0;
    for (const g of this.active.values()) {
      const fan = g.userData.ceilingFanWorldPositions as number[] | undefined;
      if (fan?.length) this.ceilingFanPosScratch.push(...fan);
      const tp = g.userData.thoughtProbes as ThoughtProbe[] | undefined;
      if (tp?.length) this.thoughtProbeScratch.push(...tp);
      const dp = g.userData.deskPhones as DeskPhoneRecord[] | undefined;
      if (dp?.length) this.deskPhoneScratch.push(...dp);
      const dm = g.userData.deskStaticMonitors as DeskStaticMonitorRecord[] | undefined;
      if (dm?.length) this.deskStaticMonitorScratch.push(...dm);
    }
  }

  getCeilingFanWorldPositions(): readonly number[] {
    return this.ceilingFanPosScratch;
  }

  getCollisionAABBs(): readonly number[] {
    this.collisionScratch.length = 0;
    for (const g of this.active.values()) {
      const part = g.userData.collisionAABBs as number[] | undefined;
      if (part) this.collisionScratch.push(...part);
    }
    return this.collisionScratch;
  }

  getDeskPhoneRecords(): readonly DeskPhoneRecord[] {
    return this.deskPhoneScratch;
  }

  getDeskStaticMonitorRecords(): readonly DeskStaticMonitorRecord[] {
    return this.deskStaticMonitorScratch;
  }

  getThoughtProbes(): readonly ThoughtProbe[] {
    return this.thoughtProbeScratch;
  }
}
