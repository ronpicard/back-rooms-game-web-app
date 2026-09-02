import * as THREE from "three";
import type { BackroomsMaterials } from "./materials";
import {
  CHUNK_SIZE,
  buildChunkGroup,
  disposeChunkGroup,
  updateCeilingLightAnimations,
} from "./chunkBuilder";
import { updateCeilingFanAnimations } from "./ceilingFans";
import { syncCeilingLightGlow } from "./ceilingLightGlow";
import type { DeskPhoneRecord } from "./deskPhoneRing";
import type { ThoughtProbe } from "./thoughtOverlay";

function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export class ChunkWorld {
  private readonly active = new Map<string, THREE.Group>();
  private readonly collisionScratch: number[] = [];
  private readonly ceilingFanPosScratch: number[] = [];
  private readonly thoughtProbeScratch: ThoughtProbe[] = [];
  private readonly deskPhoneScratch: DeskPhoneRecord[] = [];

  /**
   * @param maxManhattan — if set (e.g. `3` with `loadRadius` 2), skip far corners of the square
   *   (`|dx|+|dz|` too large) to load fewer sectors than full (2r+1)² while keeping a comfortable halo.
   */
  constructor(
    private readonly scene: THREE.Scene,
    private readonly mats: BackroomsMaterials,
    public loadRadius = 2,
    private readonly maxManhattan: number | null = null,
  ) {}

  /** Current chunk under the given world XZ position. */
  static cell(worldX: number, worldZ: number): { cx: number; cz: number } {
    const cx = Math.floor(worldX / CHUNK_SIZE);
    const cz = Math.floor(worldZ / CHUNK_SIZE);
    return { cx, cz };
  }

  update(worldX: number, worldZ: number): void {
    const { cx, cz } = ChunkWorld.cell(worldX, worldZ);
    const needed = new Set<string>();
    const r = this.loadRadius;
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (
          this.maxManhattan !== null &&
          Math.abs(dx) + Math.abs(dz) > this.maxManhattan
        ) {
          continue;
        }
        needed.add(chunkKey(cx + dx, cz + dz));
      }
    }

    for (const [id, group] of this.active) {
      if (!needed.has(id)) {
        this.scene.remove(group);
        disposeChunkGroup(group);
        this.active.delete(id);
      }
    }

    for (const id of needed) {
      if (this.active.has(id)) continue;
      const [sx, sz] = id.split(",").map(Number) as [number, number];
      const g = buildChunkGroup(sx, sz, this.mats);
      this.scene.add(g);
      this.active.set(id, g);
    }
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

  updateCeilingAnimations(
    timeSec: number,
    roarFlickerAllChunks = false,
  ): void {
    for (const g of this.active.values()) {
      updateCeilingLightAnimations(g, timeSec, roarFlickerAllChunks);
      syncCeilingLightGlow(g);
      updateCeilingFanAnimations(g, timeSec);
    }
  }

  /**
   * Refreshes fan positions, desk phones, and thought probes in one pass over loaded chunks.
   * Call once per frame before `getCeilingFanWorldPositions`, `getDeskPhoneRecords`, or `getThoughtProbes`.
   */
  syncFrameDerivedCaches(): void {
    this.ceilingFanPosScratch.length = 0;
    this.thoughtProbeScratch.length = 0;
    this.deskPhoneScratch.length = 0;
    for (const g of this.active.values()) {
      const fan = g.userData.ceilingFanWorldPositions as number[] | undefined;
      if (fan?.length) this.ceilingFanPosScratch.push(...fan);
      const tp = g.userData.thoughtProbes as ThoughtProbe[] | undefined;
      if (tp?.length) this.thoughtProbeScratch.push(...tp);
      const dp = g.userData.deskPhones as DeskPhoneRecord[] | undefined;
      if (dp?.length) this.deskPhoneScratch.push(...dp);
    }
  }

  /** Flat world-space xyz triples (valid after `syncFrameDerivedCaches`). */
  getCeilingFanWorldPositions(): readonly number[] {
    return this.ceilingFanPosScratch;
  }

  /** Merged world-space solid AABBs for all loaded chunks (reused buffer; read-only until next call). */
  getCollisionAABBs(): readonly number[] {
    this.collisionScratch.length = 0;
    for (const g of this.active.values()) {
      const part = g.userData.collisionAABBs as number[] | undefined;
      if (part) this.collisionScratch.push(...part);
    }
    return this.collisionScratch;
  }

  /** Desk phones (valid after `syncFrameDerivedCaches`). */
  getDeskPhoneRecords(): readonly DeskPhoneRecord[] {
    return this.deskPhoneScratch;
  }

  /** Interior monologue probe points (valid after `syncFrameDerivedCaches`). */
  getThoughtProbes(): readonly ThoughtProbe[] {
    return this.thoughtProbeScratch;
  }
}
