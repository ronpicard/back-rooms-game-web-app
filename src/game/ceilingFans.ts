import * as THREE from "three";
import type { BackroomsMaterials } from "./materials";
import { WALL_HEIGHT, hash2 } from "./chunkBuilder";

const DOOR_HALF = 2.15;

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type CeilingFanSpinner = { root: THREE.Object3D; speed: number };

/** Ceiling fans + world-space centers (flat xyz) for proximity audio. */
export function appendCeilingFans(
  group: THREE.Group,
  cx: number,
  cz: number,
  mats: BackroomsMaterials,
  S: number,
): void {
  const ox = cx * S;
  const oz = cz * S;
  const rnd = mulberry32(hash2(cx, cz) ^ 0xceded);
  const roll = rnd();
  let count = 0;
  if (roll < 0.14) count = 0;
  else if (roll < 0.62) count = 1;
  else count = 2;

  if (count === 0) return;

  const worldPositions: number[] = [];
  const spinners: CeilingFanSpinner[] = [];
  const yHub = WALL_HEIGHT - 0.2;
  /** Audio origin slightly below hub (ear height bias). */
  const ySound = yHub - 0.06;

  const plastic = mats.furniturePlastic;
  const metal = mats.furnitureMetal;

  for (let i = 0; i < count; i++) {
    let lx = 2.4 + rnd() * (S - 4.8);
    let lz = 2.4 + rnd() * (S - 4.8);
    if (
      Math.abs(lx - S * 0.5) < DOOR_HALF + 0.65 &&
      Math.abs(lz - S * 0.5) < DOOR_HALF + 0.65
    ) {
      lx = lx < S * 0.5 ? S * 0.5 - DOOR_HALF - 1.1 : S * 0.5 + DOOR_HALF + 1.1;
    }

    worldPositions.push(ox + lx, ySound, oz + lz);

    const fanRoot = new THREE.Group();
    fanRoot.name = `ceilingFan:${i}`;
    fanRoot.position.set(lx, yHub, lz);

    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07, 0.09, 0.11, 10),
      metal,
    );
    hub.rotation.x = Math.PI / 2;
    hub.position.y = -0.015;
    fanRoot.add(hub);

    const blades = new THREE.Group();
    blades.position.y = -0.09;
    const bladeMat = plastic;
    for (let b = 0; b < 3; b++) {
      const arm = new THREE.Group();
      arm.rotation.y = (b * Math.PI * 2) / 3;
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.011, 0.1),
        bladeMat,
      );
      blade.position.x = 0.36;
      arm.add(blade);
      blades.add(arm);
    }
    fanRoot.add(blades);
    group.add(fanRoot);

    spinners.push({ root: blades, speed: 2.0 + rnd() * 1.6 });
  }

  group.userData.ceilingFanWorldPositions = worldPositions;
  group.userData.ceilingFanSpinners = spinners;
}

export function updateCeilingFanAnimations(
  group: THREE.Group,
  timeSec: number,
): void {
  const spinners = group.userData.ceilingFanSpinners as
    | CeilingFanSpinner[]
    | undefined;
  if (!spinners?.length) return;
  for (const { root, speed } of spinners) {
    root.rotation.y = timeSec * speed;
  }
}
