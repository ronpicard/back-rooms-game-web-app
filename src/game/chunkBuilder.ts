import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BackroomsMaterials } from "./materials";
import { appendChunkFurniture } from "./chunkFurniture";
import { appendCeilingFans } from "./ceilingFans";
import { appendWallMirrors } from "./wallMirrors";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

export const CHUNK_SIZE = 18;
export const WALL_HEIGHT = 3.35;
const WALL_T = 0.14;
/** Center doorway width on perimeter walls (matches wall gap geometry). */
export const DOOR_WIDTH = 4.2;

/** Drop ceiling grid — matches fluorescent tile layout in reference photos. */
const CEILING_TILES = 12;
/** Tile column/row indices (0-based) for the 3×3 square fixtures. */
const LIGHT_CELL_INDICES = [2, 5, 8];

/** Baseboard height; perimeter walls start above this so trim does not z-fight with wallpaper. */
const TRIM_H = 0.14;

type Box = { sx: number; sy: number; sz: number; px: number; py: number; pz: number };

/** World-space AABBs for walls + perimeter trim (flat: minX,minY,minZ,maxX,maxY,maxZ, …). */
export function chunkSolidAABBs(
  cx: number,
  cz: number,
  chunkSeed: number = hash2(cx, cz),
  wallMask: CorridorWallMask = CORRIDOR_WALLS_ALL_OPEN,
): number[] {
  const ox = cx * CHUNK_SIZE;
  const oz = cz * CHUNK_SIZE;
  const wallBoxes = [
    ...perimeterWallsWithMask(wallMask),
    ...interiorBoxesFromSeed(chunkSeed),
  ];
  const solids = [...wallBoxes, ...perimeterTrimBoxesForMask(wallMask)];
  const flat: number[] = [];
  for (const b of solids) {
    const hx = b.sx * 0.5;
    const hy = b.sy * 0.5;
    const hz = b.sz * 0.5;
    flat.push(
      ox + b.px - hx,
      b.py - hy,
      oz + b.pz - hz,
      ox + b.px + hx,
      b.py + hy,
      oz + b.pz + hz,
    );
  }
  return flat;
}

function mergeBoxes(boxes: Box[], material: THREE.Material): THREE.Mesh {
  const geoms: THREE.BufferGeometry[] = [];
  for (const b of boxes) {
    const g = new THREE.BoxGeometry(b.sx, b.sy, b.sz);
    g.translate(b.px, b.py, b.pz);
    geoms.push(g);
  }
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();
  if (!merged) {
    const empty = new THREE.BufferGeometry();
    return new THREE.Mesh(empty, material);
  }
  return new THREE.Mesh(merged, material);
}

/** When `open* === true`, a doorway gap exists at chunk center on that side (original Backrooms layout). */
export type CorridorWallMask = {
  openNorth: boolean;
  openSouth: boolean;
  openWest: boolean;
  openEast: boolean;
};

export const CORRIDOR_WALLS_ALL_OPEN: CorridorWallMask = {
  openNorth: true,
  openSouth: true,
  openWest: true,
  openEast: true,
};

function perimeterWallsWithMask(m: CorridorWallMask): Box[] {
  const S = CHUNK_SIZE;
  const H = WALL_HEIGHT;
  const T = WALL_T;
  const D = DOOR_WIDTH;
  const mid = S / 2;
  const halfDoor = D / 2;
  const wallH = H - TRIM_H;
  const wallPy = TRIM_H + wallH / 2;

  const boxes: Box[] = [];

  const westLenA = Math.max(0.05, mid - halfDoor - T);
  const westLenB = Math.max(0.05, mid - halfDoor - T);
  const northLenA = Math.max(0.05, mid - halfDoor - T);
  const northLenB = Math.max(0.05, mid - halfDoor - T);

  if (m.openWest) {
    boxes.push(
      { sx: T, sy: wallH, sz: westLenA, px: T / 2, py: wallPy, pz: westLenA / 2 },
      {
        sx: T,
        sy: wallH,
        sz: westLenB,
        px: T / 2,
        py: wallPy,
        pz: S - westLenB / 2,
      },
    );
  } else {
    boxes.push({
      sx: T,
      sy: wallH,
      sz: S,
      px: T / 2,
      py: wallPy,
      pz: S / 2,
    });
  }

  if (m.openEast) {
    boxes.push(
      {
        sx: T,
        sy: wallH,
        sz: westLenA,
        px: S - T / 2,
        py: wallPy,
        pz: westLenA / 2,
      },
      {
        sx: T,
        sy: wallH,
        sz: westLenB,
        px: S - T / 2,
        py: wallPy,
        pz: S - westLenB / 2,
      },
    );
  } else {
    boxes.push({
      sx: T,
      sy: wallH,
      sz: S,
      px: S - T / 2,
      py: wallPy,
      pz: S / 2,
    });
  }

  if (m.openNorth) {
    boxes.push(
      {
        sx: northLenA,
        sy: wallH,
        sz: T,
        px: northLenA / 2,
        py: wallPy,
        pz: T / 2,
      },
      {
        sx: northLenB,
        sy: wallH,
        sz: T,
        px: S - northLenB / 2,
        py: wallPy,
        pz: T / 2,
      },
    );
  } else {
    boxes.push({
      sx: S,
      sy: wallH,
      sz: T,
      px: S / 2,
      py: wallPy,
      pz: T / 2,
    });
  }

  if (m.openSouth) {
    boxes.push(
      {
        sx: northLenA,
        sy: wallH,
        sz: T,
        px: northLenA / 2,
        py: wallPy,
        pz: S - T / 2,
      },
      {
        sx: northLenB,
        sy: wallH,
        sz: T,
        px: S - northLenB / 2,
        py: wallPy,
        pz: S - T / 2,
      },
    );
  } else {
    boxes.push({
      sx: S,
      sy: wallH,
      sz: T,
      px: S / 2,
      py: wallPy,
      pz: S - T / 2,
    });
  }

  return boxes;
}

/** Baseboard on outer walls only; same XZ layout as perimeter walls for this mask. */
function perimeterTrimBoxesForMask(m: CorridorWallMask): Box[] {
  const trimY = TRIM_H / 2;
  return perimeterWallsWithMask(m).map((w) => ({
    sx: w.sx,
    sy: TRIM_H,
    sz: w.sz,
    px: w.px,
    py: trimY,
    pz: w.pz,
  }));
}

export function hash2(cx: number, cz: number): number {
  let h = cx * 374761393 + cz * 668265263;
  h = (h ^ (h >>> 13)) * 1274126177;
  return h ^ (h >>> 16);
}

/**
 * Stable per-sector seed: `layoutSeed === 0` preserves legacy `hash2(cx,cz)` behavior.
 * Any other layout seed XOR-mixes in so the whole level layout is deterministic from one number.
 */
export function chunkRngSeed(cx: number, cz: number, layoutSeed: number): number {
  const base = hash2(cx, cz);
  if (layoutSeed === 0) return base;
  let h = base ^ Math.imul(layoutSeed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489917);
  return h ^ (h >>> 16);
}

/** Local-space wall / trim boxes for furniture placement and collision (same set as chunk solids minus world offset). */
export function chunkObstacleBoxesLocal(
  cx: number,
  cz: number,
  chunkSeed: number = hash2(cx, cz),
  wallMask: CorridorWallMask = CORRIDOR_WALLS_ALL_OPEN,
): Box[] {
  return [
    ...perimeterWallsWithMask(wallMask),
    ...interiorBoxesFromSeed(chunkSeed),
    ...perimeterTrimBoxesForMask(wallMask),
  ];
}

function interiorVariantFromSeed(chunkSeed: number): number {
  return Math.abs(chunkSeed) % 5;
}

function interiorBoxesFromSeed(chunkSeed: number): Box[] {
  const S = CHUNK_SIZE;
  const H = WALL_HEIGHT;
  const T = WALL_T;
  const v = interiorVariantFromSeed(chunkSeed);
  const boxes: Box[] = [];

  if (v === 1) {
    boxes.push({ sx: 1.1, sy: H, sz: 1.1, px: S * 0.35, py: H / 2, pz: S * 0.42 });
  } else if (v === 2) {
    const len = S * 0.55;
    boxes.push({
      sx: T,
      sy: H * 0.95,
      sz: len,
      px: S * 0.55,
      py: H * 0.475,
      pz: S * 0.5,
    });
    boxes.push({
      sx: len * 0.45,
      sy: H * 0.95,
      sz: T,
      px: S * 0.32,
      py: H * 0.475,
      pz: S * 0.28,
    });
  } else if (v === 3) {
    boxes.push({ sx: 0.9, sy: H, sz: 0.9, px: S * 0.28, py: H / 2, pz: S * 0.33 });
    boxes.push({ sx: 0.9, sy: H, sz: 0.9, px: S * 0.72, py: H / 2, pz: S * 0.66 });
  } else if (v === 4) {
    const low = H * 0.55;
    boxes.push({
      sx: S * 0.22,
      sy: low,
      sz: T,
      px: S * 0.38,
      py: low / 2,
      pz: S * 0.62,
    });
    boxes.push({
      sx: T,
      sy: low,
      sz: S * 0.22,
      px: S * 0.62,
      py: low / 2,
      pz: S * 0.38,
    });
  }

  return boxes;
}

function u32hash(x: number): number {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * Horror-style fluorescent: long dark stretches, full on, and quick stutters.
 * Deterministic from `seed` so each sector stays stable.
 */
function horrorFlickerFactor(timeSec: number, seed: number): number {
  const p = 2.4 + (u32hash(seed) % 2600) / 1000;
  const phase = ((seed & 0xffff) / 0xffff) * p;
  const u = ((timeSec + phase) % p + p) % p;

  if (u < p * 0.5) {
    const spark = u32hash(Math.floor(timeSec * 32) ^ seed);
    return (spark & 511) === 0 ? 0.06 : 0;
  }

  let level = 1;
  const dip = u32hash(Math.floor(timeSec * 22) + seed * 13);
  if ((dip & 31) < 1) level = 0.15 + (dip % 80) / 400;
  const micro = u32hash(Math.floor(timeSec * 55) ^ (seed << 3));
  if ((micro & 255) < 2) level *= 0.35;
  return level;
}

/** Chaotic 0..1 for first-room exit roar: fast stutters and dim surges across all sectors. */
function roarCeilingFlickerFactor(timeSec: number, seed: number): number {
  const t = timeSec * (16 + (u32hash(seed) % 900) / 100);
  const n1 = u32hash(Math.floor(timeSec * 48) ^ seed);
  const n2 = u32hash(Math.floor(timeSec * 35) ^ (seed * 7));
  const spike = (n1 & 127) < 10 ? 0.04 + (n2 % 120) / 600 : 0;
  const s =
    0.42 +
    0.58 *
      (0.5 + 0.5 * Math.sin(t)) *
      (0.5 + 0.5 * Math.sin(t * 2.7 + (seed & 15) * 0.4));
  const q = u32hash(Math.floor(timeSec * 62) + seed * 11);
  const stutter = (q & 63) < 5 ? 0.1 : 1;
  return Math.max(0.06, Math.min(1, s * stutter + spike));
}

type CeilingHorrorFlicker = {
  panelMat: THREE.MeshStandardMaterial;
  emitLo: number;
  emitHi: number;
  seed: number;
};

type CeilingLitPanelRec = {
  mat: THREE.MeshStandardMaterial;
  baseline: number;
  seed: number;
};

/** Fluorescent panels to strobe (bright vs “dead”) when the monster is in this chunk. */
export type CeilingMonsterStrobeTarget = {
  mat: THREE.MeshStandardMaterial;
  onIntensity: number;
  offIntensity: number;
  onEmissive: THREE.Color;
  offEmissive: THREE.Color;
  /** Albedo while “tube is lit” — not just emissive, so panels read like real fluorescents. */
  onColor: THREE.Color;
  offColor: THREE.Color;
  /** Snapshot when the chunk was built — reapplied after intro roar flicker ends. */
  restIntensity: number;
  restEmissive: THREE.Color;
  restColor: THREE.Color;
};

function pushMonsterStrobeTarget(
  group: THREE.Group,
  mat: THREE.MeshStandardMaterial,
  onIntensity: number,
  offIntensity: number,
  onEmissiveHex: string,
  offEmissiveHex: string,
  onColorHex: string,
  offColorHex: string,
): void {
  const list = (group.userData.ceilingMonsterStrobeTargets ?? []) as CeilingMonsterStrobeTarget[];
  list.push({
    mat,
    onIntensity,
    offIntensity,
    onEmissive: new THREE.Color(onEmissiveHex),
    offEmissive: new THREE.Color(offEmissiveHex),
    onColor: new THREE.Color(onColorHex),
    offColor: new THREE.Color(offColorHex),
    restIntensity: mat.emissiveIntensity,
    restEmissive: mat.emissive.clone(),
    restColor: mat.color.clone(),
  });
  group.userData.ceilingMonsterStrobeTargets = list;
}

/** Return ceiling fixture materials to their normal room look (after intro strobe). */
export function restoreCeilingMonsterStrobeTargetsToRest(group: THREE.Group): void {
  const targets = group.userData.ceilingMonsterStrobeTargets as
    | CeilingMonsterStrobeTarget[]
    | undefined;
  if (!targets?.length) return;
  for (const t of targets) {
    t.mat.emissiveIntensity = t.restIntensity;
    t.mat.emissive.copy(t.restEmissive);
    t.mat.color.copy(t.restColor);
  }
}

function applyCeilingStrobeTargetState(t: CeilingMonsterStrobeTarget, on: boolean): void {
  if (on) {
    t.mat.emissiveIntensity = t.onIntensity;
    t.mat.emissive.copy(t.onEmissive);
    t.mat.color.copy(t.onColor);
  } else {
    t.mat.emissiveIntensity = t.offIntensity;
    t.mat.emissive.copy(t.offEmissive);
    t.mat.color.copy(t.offColor);
  }
}

/** Independent square-wave toggles per fixture material (not one shared beat). */
export function applyMonsterRoomCeilingStrobe(
  group: THREE.Group,
  timeSec: number,
  phaseSeed: number,
): void {
  const targets = group.userData.ceilingMonsterStrobeTargets as
    | CeilingMonsterStrobeTarget[]
    | undefined;
  if (!targets?.length) return;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    const h = u32hash(phaseSeed ^ i * 0x9e3779b1 ^ i * 0x85ebca6b);
    const period = 0.052 + (h & 63) * 0.0034;
    const tOff = ((h >>> 10) & 255) * 0.013;
    const on = (Math.floor((timeSec + tOff) / period) & 1) === 0;
    applyCeilingStrobeTargetState(t, on);
  }
}

/** Intro roar: every chunk’s ceiling fixtures flash on/off on desynchronized schedules. */
export function applyRoarIntroLightChaos(
  group: THREE.Group,
  timeSec: number,
  phaseSeed: number,
): void {
  const targets = group.userData.ceilingMonsterStrobeTargets as
    | CeilingMonsterStrobeTarget[]
    | undefined;
  if (!targets?.length) return;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i]!;
    const h = u32hash(phaseSeed ^ i * 0x811c9dc5 ^ (i + 1) * 0xc2b2ae35);
    const period = 0.038 + (h & 47) * 0.004;
    const tOff = ((h >>> 8) & 191) * 0.021;
    const on = (Math.floor((timeSec + tOff) / period) & 1) === 0;
    applyCeilingStrobeTargetState(t, on);
  }
}

function pushCeilingLitPanel(
  group: THREE.Group,
  mat: THREE.MeshStandardMaterial,
  baseline: number,
  seed: number,
): void {
  const list = (group.userData.ceilingLitPanels ?? []) as CeilingLitPanelRec[];
  list.push({ mat, baseline, seed: seed ^ (list.length * 0x9e3779b1) });
  group.userData.ceilingLitPanels = list;
}

function makeDeadPanelMaterial(mats: BackroomsMaterials): THREE.MeshStandardMaterial {
  const m = mats.lightPanel.clone() as THREE.MeshStandardMaterial;
  m.color = new THREE.Color("#454038");
  m.emissive = new THREE.Color("#2a261c");
  m.emissiveIntensity = 0.035;
  return m;
}

function ceilingCellSize(): number {
  return CHUNK_SIZE / CEILING_TILES;
}

/** Centers of the 3×3 square light panels, aligned to the ceiling grid. */
function ceilingLightSquareCenters(): { px: number; pz: number }[] {
  const cell = ceilingCellSize();
  const out: { px: number; pz: number }[] = [];
  for (const i of LIGHT_CELL_INDICES) {
    for (const j of LIGHT_CELL_INDICES) {
      out.push({ px: (i + 0.5) * cell, pz: (j + 0.5) * cell });
    }
  }
  return out;
}

/** Middle fixture in the 3×3 grid (grid line 5 × 5) — matches chunk center on XZ. */
const PRIMARY_CEILING_LIGHT_INDEX = 4;

function addEightDeadOneLitPanel(
  group: THREE.Group,
  centers: { px: number; pz: number }[],
  litIdx: number,
  sq: number,
  yLight: number,
  lightH: number,
  dead: THREE.MeshStandardMaterial,
  litMat: THREE.MeshStandardMaterial,
  disposeLit: boolean,
): void {
  const geomsDead: THREE.BufferGeometry[] = [];
  for (let k = 0; k < centers.length; k++) {
    if (k === litIdx) continue;
    const c = centers[k]!;
    const g = new THREE.BoxGeometry(sq, lightH, sq);
    g.translate(c.px, yLight, c.pz);
    geomsDead.push(g);
  }
  const mergedDead = mergeGeometries(geomsDead, false);
  for (const g of geomsDead) g.dispose();
  group.add(new THREE.Mesh(mergedDead ?? new THREE.BufferGeometry(), dead));

  const lit = centers[litIdx]!;
  const gOne = new THREE.BoxGeometry(sq, lightH, sq);
  gOne.translate(lit.px, yLight, lit.pz);
  if (disposeLit) pushDisposeMaterial(group, litMat);
  group.add(new THREE.Mesh(gOne, litMat));
}

/** Square recessed panel edge length (XZ), one “fixture tile”. */
function squareLightPanelSize(): number {
  return ceilingCellSize() * 0.78;
}

/** Grout plane + raised tile grid (photo-style suspended ceiling). */
function addTiledCeiling(
  group: THREE.Group,
  S: number,
  tileMat: THREE.MeshStandardMaterial,
  groutMat: THREE.MeshStandardMaterial,
): void {
  const n = CEILING_TILES;
  const cell = S / n;
  const yGrout = WALL_HEIGHT - 0.003;
  const groutGeo = new THREE.PlaneGeometry(S, S);
  const grout = new THREE.Mesh(groutGeo, groutMat);
  grout.rotation.x = Math.PI / 2;
  grout.position.set(S / 2, yGrout, S / 2);
  group.add(grout);

  const tileH = 0.032;
  const yTileCenter = yGrout - tileH / 2 - 0.001;
  const inset = 0.91;
  const geoms: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const g = new THREE.BoxGeometry(cell * inset, tileH, cell * inset);
      g.translate((i + 0.5) * cell, yTileCenter, (j + 0.5) * cell);
      geoms.push(g);
    }
  }
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();
  group.add(new THREE.Mesh(merged ?? new THREE.BufferGeometry(), tileMat));
}

/** `dark` = dead fixtures. Lit kinds use emissive ceiling panels only (no PointLights). */
export type CeilingLightKind = "dark" | "steady" | "single_dim" | "horror";

export function getCeilingLightKind(
  cx: number,
  cz: number,
  chunkSeed: number = hash2(cx, cz),
): CeilingLightKind {
  const h = Math.abs(chunkSeed) % 10;
  if (h < 3) return "dark";
  if (h < 7) return "steady";
  if (h < 9) return "single_dim";
  return "horror";
}

function pushDisposeMaterial(group: THREE.Group, mat: THREE.Material): void {
  const list = (group.userData.disposeMaterials ?? []) as THREE.Material[];
  list.push(mat);
  group.userData.disposeMaterials = list;
}

function addCeilingLighting(
  group: THREE.Group,
  cx: number,
  cz: number,
  mats: BackroomsMaterials,
  chunkSeed: number,
): void {
  const sq = squareLightPanelSize();
  const yLight = WALL_HEIGHT - 0.026;
  const lightH = 0.028;
  const kind = getCeilingLightKind(cx, cz, chunkSeed);
  const centers = ceilingLightSquareCenters();
  const seed = chunkSeed;

  const mergedPanels = (panelMat: THREE.MeshStandardMaterial, disposeMat: boolean): void => {
    const geoms: THREE.BufferGeometry[] = [];
    for (const c of centers) {
      const g = new THREE.BoxGeometry(sq, lightH, sq);
      g.translate(c.px, yLight, c.pz);
      geoms.push(g);
    }
    const merged = mergeGeometries(geoms, false);
    for (const g of geoms) g.dispose();
    if (disposeMat) pushDisposeMaterial(group, panelMat);
    group.add(new THREE.Mesh(merged ?? new THREE.BufferGeometry(), panelMat));
  };

  if (kind === "dark") {
    const dead = makeDeadPanelMaterial(mats);
    pushDisposeMaterial(group, dead);
    mergedPanels(dead, false);
    pushMonsterStrobeTarget(
      group,
      dead,
      1.95,
      0.035,
      "#fff4e6",
      "#2a261c",
      "#fffef8",
      "#454038",
    );
    return;
  }

  if (kind === "steady") {
    const litIdx = PRIMARY_CEILING_LIGHT_INDEX;
    const dead = makeDeadPanelMaterial(mats);
    pushDisposeMaterial(group, dead);
    const litMat = mats.lightPanel.clone() as THREE.MeshStandardMaterial;
    litMat.emissive = new THREE.Color("#fff6dc");
    litMat.color = new THREE.Color("#fffef4");
    litMat.emissiveIntensity = 1.75;
    pushDisposeMaterial(group, litMat);
    pushCeilingLitPanel(group, litMat, 1.75, seed);
    addEightDeadOneLitPanel(
      group,
      centers,
      litIdx,
      sq,
      yLight,
      lightH,
      dead,
      litMat,
      false,
    );
    pushMonsterStrobeTarget(
      group,
      dead,
      1.65,
      0.012,
      "#f6edd8",
      "#1a1814",
      "#fffef6",
      "#454038",
    );
    pushMonsterStrobeTarget(
      group,
      litMat,
      2.15,
      0.018,
      "#fffef4",
      "#120c08",
      "#fffff8",
      "#fffef4",
    );
    return;
  }

  if (kind === "single_dim") {
    const idx = Math.abs(seed ^ (cx * 31 + cz * 17)) % centers.length;
    const dead = makeDeadPanelMaterial(mats);
    pushDisposeMaterial(group, dead);
    const oneMat = mats.lightPanel.clone() as THREE.MeshStandardMaterial;
    oneMat.emissiveIntensity = 0.78;
    oneMat.emissive = new THREE.Color("#f2e2c0");
    oneMat.color = new THREE.Color("#d2c4a8");
    pushDisposeMaterial(group, oneMat);
    pushCeilingLitPanel(group, oneMat, 0.78, seed);
    addEightDeadOneLitPanel(
      group,
      centers,
      idx,
      sq,
      yLight,
      lightH,
      dead,
      oneMat,
      false,
    );
    pushMonsterStrobeTarget(
      group,
      dead,
      1.55,
      0.012,
      "#efe4d0",
      "#1a1814",
      "#fffaf0",
      "#454038",
    );
    pushMonsterStrobeTarget(
      group,
      oneMat,
      1.25,
      0.018,
      "#fff6e0",
      "#100808",
      "#fffef4",
      "#d2c4a8",
    );
    return;
  }

  const litIdx = PRIMARY_CEILING_LIGHT_INDEX;
  const dead = makeDeadPanelMaterial(mats);
  pushDisposeMaterial(group, dead);
  const panelMat = mats.lightPanel.clone() as THREE.MeshStandardMaterial;
  pushDisposeMaterial(group, panelMat);
  panelMat.emissiveIntensity = 0.04;
  const horrorEmitHi = 1.35;
  pushCeilingLitPanel(group, panelMat, horrorEmitHi, seed);
  addEightDeadOneLitPanel(
    group,
    centers,
    litIdx,
    sq,
    yLight,
    lightH,
    dead,
    panelMat,
    false,
  );

  group.userData.ceilingHorrorFlicker = {
    panelMat,
    emitLo: 0.03,
    emitHi: horrorEmitHi,
    seed,
  } satisfies CeilingHorrorFlicker;
  pushMonsterStrobeTarget(
    group,
    dead,
    1.72,
    0.012,
    "#f2e8d8",
    "#0c0a08",
    "#fffef6",
    "#454038",
  );
  pushMonsterStrobeTarget(
    group,
    panelMat,
    1.52,
    0.018,
    "#fff8ec",
    "#100808",
    "#fffff6",
    "#f0e8d8",
  );
  updateCeilingLightAnimations(group, 0);
}

export function updateCeilingLightAnimations(
  group: THREE.Group,
  timeSec: number,
  roarFlickerAllChunks = false,
): void {
  const panels = group.userData.ceilingLitPanels as CeilingLitPanelRec[] | undefined;
  const h = group.userData.ceilingHorrorFlicker as CeilingHorrorFlicker | undefined;

  if (roarFlickerAllChunks && panels?.length) {
    for (const p of panels) {
      const f = roarCeilingFlickerFactor(timeSec, p.seed);
      p.mat.emissiveIntensity = p.baseline * f;
    }
    return;
  }

  if (panels?.length) {
    for (const p of panels) {
      if (!h || p.mat !== h.panelMat) {
        p.mat.emissiveIntensity = p.baseline;
      }
    }
  }

  if (!h) return;
  const f = horrorFlickerFactor(timeSec, h.seed);
  h.panelMat.emissiveIntensity = h.emitLo + f * (h.emitHi - h.emitLo);
}

export function buildChunkGroup(
  cx: number,
  cz: number,
  mats: BackroomsMaterials,
  layoutSeed = 0,
  wallMask: CorridorWallMask = CORRIDOR_WALLS_ALL_OPEN,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `chunk:${cx},${cz}`;
  group.userData.chunk = { cx, cz };

  const ox = cx * CHUNK_SIZE;
  const oz = cz * CHUNK_SIZE;
  group.position.set(ox, 0, oz);

  const S = CHUNK_SIZE;
  const cSeed = chunkRngSeed(cx, cz, layoutSeed);

  const floorGeo = new THREE.PlaneGeometry(S, S, 1, 1);
  const floor = new THREE.Mesh(floorGeo, mats.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(S / 2, 0.001, S / 2);
  group.add(floor);

  const lightKind = getCeilingLightKind(cx, cz, cSeed);
  const dimCeiling = lightKind === "single_dim" || lightKind === "dark";
  const tileMat = dimCeiling
    ? (() => {
        const cm = mats.ceiling.clone();
        cm.color.multiplyScalar(lightKind === "dark" ? 0.68 : 0.72);
        pushDisposeMaterial(group, cm);
        return cm;
      })()
    : mats.ceiling;
  const groutMat = (() => {
    const g = mats.ceiling.clone();
    g.color = new THREE.Color("#b8ae9a");
    g.roughness = 0.94;
    if (dimCeiling) {
      g.color.multiplyScalar(lightKind === "dark" ? 0.68 : 0.72);
    }
    pushDisposeMaterial(group, g);
    return g;
  })();
  addTiledCeiling(group, S, tileMat, groutMat);

  const wallBoxes = [...perimeterWallsWithMask(wallMask), ...interiorBoxesFromSeed(cSeed)];
  const walls = mergeBoxes(wallBoxes, mats.wall);
  group.add(walls);

  group.add(mergeBoxes(perimeterTrimBoxesForMask(wallMask), mats.trim));

  const baseColl = chunkSolidAABBs(cx, cz, cSeed, wallMask);
  const furnColl = appendChunkFurniture(
    group,
    cx,
    cz,
    mats,
    CHUNK_SIZE,
    chunkObstacleBoxesLocal(cx, cz, cSeed, wallMask),
    cSeed,
    interiorBoxesFromSeed(cSeed),
  );
  group.userData.collisionAABBs = [...baseColl, ...furnColl];

  appendWallMirrors(group, cx, cz, mats, CHUNK_SIZE, cSeed);

  appendCeilingFans(group, cx, cz, mats, CHUNK_SIZE);

  addCeilingLighting(group, cx, cz, mats, cSeed);

  return group;
}

export function disposeChunkGroup(group: THREE.Group): void {
  group.traverse((obj: THREE.Object3D) => {
    if (obj instanceof Reflector) {
      obj.dispose();
    }
    if (obj instanceof THREE.Mesh) {
      obj.geometry?.dispose();
    }
  });
  const extra = group.userData.disposeMaterials as THREE.Material[] | undefined;
  if (extra) {
    for (const m of extra) {
      m.dispose();
    }
  }
  group.userData.disposeMaterials = undefined;
  group.userData.ceilingHorrorFlicker = undefined;
  group.userData.ceilingFanWorldPositions = undefined;
  group.userData.ceilingFanSpinners = undefined;
  group.userData.thoughtProbes = undefined;
  group.userData.ceilingMonsterStrobeTargets = undefined;
}
