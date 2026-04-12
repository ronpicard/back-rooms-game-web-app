import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BackroomsMaterials } from "./materials";
import type { DeskPhoneRecord } from "./deskPhoneRing";
import type { DeskStaticMonitorRecord } from "./deskMonitorStatic";
import type { ThoughtProbe } from "./thoughtOverlay";
import {
  sampleAlongWallHang,
  wallsOrderedSparseFirst,
  type WallHangSlots,
} from "./wallHangPlacement";

type ObstacleBox = {
  sx: number;
  sy: number;
  sz: number;
  px: number;
  py: number;
  pz: number;
};

type Aabb2 = { minX: number; maxX: number; minZ: number; maxZ: number };

const WALL_T = 0.14;
const DOOR_HALF = 2.15;
const FURN_PAD = 0.32;
const CENTER_CLEAR = 2.2;

/** Segment [start, start+len] along a wall axis avoids the door opening (chunk center). */
function spanClearsDoor1D(start: number, len: number, S: number): boolean {
  const door0 = S / 2 - DOOR_HALF - 0.38;
  const door1 = S / 2 + DOOR_HALF + 0.38;
  const a = start;
  const b = start + len;
  return b <= door0 || a >= door1;
}

/** Positions along a wall axis (x for north/south-facing sofas, z for east/west) that clear doorways. */
function sofaAlongCandidates(sofaSpan: number, S: number): number[] {
  const margin = 1.12;
  const maxStart = S - margin - sofaSpan;
  if (maxStart < margin) return [];
  const step = 0.55;
  const out: number[] = [];
  for (let u = margin; u <= maxStart + 1e-6; u += step) {
    const along = Math.min(u, maxStart);
    if (spanClearsDoor1D(along, sofaSpan, S)) out.push(along);
  }
  return out;
}

function shuffleInPlace<T>(arr: T[], rnd: () => number): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
}

/** Wall index 0–3: 0 = low Z, 1 = high Z, 2 = low X, 3 = high X (flush to perimeter). */
function sofaAabbForWall(
  wallPick: number,
  along: number,
  sofaW: number,
  sofaD: number,
  S: number,
): Aabb2 | null {
  if (wallPick === 0) {
    if (!spanClearsDoor1D(along, sofaW, S)) return null;
    const z0 = WALL_T;
    return { minX: along, maxX: along + sofaW, minZ: z0, maxZ: z0 + sofaD };
  }
  if (wallPick === 1) {
    if (!spanClearsDoor1D(along, sofaW, S)) return null;
    const z1 = S - WALL_T;
    return { minX: along, maxX: along + sofaW, minZ: z1 - sofaD, maxZ: z1 };
  }
  if (wallPick === 2) {
    if (!spanClearsDoor1D(along, sofaW, S)) return null;
    const x0 = WALL_T;
    return { minX: x0, maxX: x0 + sofaD, minZ: along, maxZ: along + sofaW };
  }
  if (!spanClearsDoor1D(along, sofaW, S)) return null;
  const x1 = S - WALL_T;
  return { minX: x1 - sofaD, maxX: x1, minZ: along, maxZ: along + sofaW };
}

function pushSofaGeoms(
  fabricGeoms: THREE.BufferGeometry[],
  a: Aabb2,
  wallPick: number,
  seatY: number,
  backH: number,
  backT: number,
): void {
  const cxw = (a.minX + a.maxX) / 2;
  const czz = (a.minZ + a.maxZ) / 2;
  const baseG = new THREE.BoxGeometry(a.maxX - a.minX, seatY, a.maxZ - a.minZ);
  baseG.translate(cxw, seatY / 2, czz);
  fabricGeoms.push(baseG);
  let bg: THREE.BoxGeometry;
  if (wallPick <= 1) {
    const backZ = wallPick === 0 ? a.minZ + backT / 2 : a.maxZ - backT / 2;
    bg = new THREE.BoxGeometry(a.maxX - a.minX - 0.08, backH, backT);
    bg.translate(cxw, seatY + backH / 2, backZ);
  } else {
    const backX = wallPick === 2 ? a.minX + backT / 2 : a.maxX - backT / 2;
    bg = new THREE.BoxGeometry(backT, backH, a.maxZ - a.minZ - 0.08);
    bg.translate(backX, seatY + backH / 2, czz);
  }
  fabricGeoms.push(bg);
}

/** Chunk-local procedural filing cabinet: metal shell + misc drawer fronts (handles optional). */
function pushFilingCabinetGeoms(
  metalGeoms: THREE.BufferGeometry[],
  miscGeoms: THREE.BufferGeometry[],
  a: Aabb2,
  cabH: number,
  rot: number,
  rnd: () => number,
): void {
  const cx = (a.minX + a.maxX) / 2;
  const cz = (a.minZ + a.maxZ) / 2;
  const bw = a.maxX - a.minX;
  const bd = a.maxZ - a.minZ;
  const bodyG = new THREE.BoxGeometry(bw, cabH, bd);
  bodyG.translate(cx, cabH * 0.5, cz);
  metalGeoms.push(bodyG);

  const topCap = 0.1;
  const bottomGap = 0.05;
  const drawerCount = 3 + (rnd() < 0.4 ? 1 : 0);
  const usableH = cabH - topCap - bottomGap;
  const dh = usableH / drawerCount;
  const faceInset = 0.02;
  const plateT = 0.02;

  for (let i = 0; i < drawerCount; i++) {
    const y0 = bottomGap + i * dh + 0.012;
    const y1 = bottomGap + (i + 1) * dh - 0.018;
    if (y1 <= y0 + 0.04) continue;
    const yy = (y0 + y1) * 0.5;
    const fh = y1 - y0;

    if (rot === 0) {
      const fw = bw * 0.88;
      const g = new THREE.BoxGeometry(fw, fh, plateT);
      g.translate(cx, yy, a.maxZ - plateT * 0.5 - faceInset);
      miscGeoms.push(g);
    } else if (rot === 2) {
      const fw = bw * 0.88;
      const g = new THREE.BoxGeometry(fw, fh, plateT);
      g.translate(cx, yy, a.minZ + plateT * 0.5 + faceInset);
      miscGeoms.push(g);
    } else if (rot === 1) {
      const fz = bd * 0.88;
      const g = new THREE.BoxGeometry(plateT, fh, fz);
      g.translate(a.maxX - plateT * 0.5 - faceInset, yy, cz);
      miscGeoms.push(g);
    } else {
      const fz = bd * 0.88;
      const g = new THREE.BoxGeometry(plateT, fh, fz);
      g.translate(a.minX + plateT * 0.5 + faceInset, yy, cz);
      miscGeoms.push(g);
    }
  }

  const capG = new THREE.BoxGeometry(bw * 1.02, 0.045, bd * 1.02);
  capG.translate(cx, cabH - 0.0225, cz);
  metalGeoms.push(capG);
}

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boxXZ(b: ObstacleBox): Aabb2 {
  const hx = b.sx * 0.5;
  const hz = b.sz * 0.5;
  return {
    minX: b.px - hx,
    maxX: b.px + hx,
    minZ: b.pz - hz,
    maxZ: b.pz + hz,
  };
}

function overlaps2D(a: Aabb2, b: Aabb2, pad: number): boolean {
  return !(
    a.maxX + pad <= b.minX ||
    a.minX - pad >= b.maxX ||
    a.maxZ + pad <= b.minZ ||
    a.minZ - pad >= b.maxZ
  );
}

function inCenterSpawnClear(a: Aabb2, S: number): boolean {
  const cx = S * 0.5;
  const cz = S * 0.5;
  const m = CENTER_CLEAR * 0.5;
  return !(
    a.maxX < cx - m ||
    a.minX > cx + m ||
    a.maxZ < cz - m ||
    a.minZ > cz + m
  );
}

function pushDisposeMaterial(group: THREE.Group, mat: THREE.Material): void {
  const list = (group.userData.disposeMaterials ?? []) as THREE.Material[];
  list.push(mat);
  group.userData.disposeMaterials = list;
}

function mergeFromGeoms(
  geoms: THREE.BufferGeometry[],
  mat: THREE.Material,
): THREE.Mesh {
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();
  return new THREE.Mesh(merged ?? new THREE.BufferGeometry(), mat);
}

/** World-space collision AABB from chunk-local xz + y range. */
function pushColl(
  out: number[],
  ox: number,
  oz: number,
  a: Aabb2,
  y0: number,
  y1: number,
): void {
  out.push(ox + a.minX, y0, oz + a.minZ, ox + a.maxX, y1, oz + a.maxZ);
}

function randomPhotoCanvas(seed: number): THREE.CanvasTexture {
  const w = 128;
  const h = 160;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const rnd = mulberry32(seed);
  const hue = rnd() * 360;
  const grd = ctx.createLinearGradient(0, 0, w, h);
  grd.addColorStop(0, `hsl(${hue} 35% 72%)`);
  grd.addColorStop(0.5, `hsl(${(hue + 40) % 360} 28% 58%)`);
  grd.addColorStop(1, `hsl(${(hue + 80) % 360} 40% 48%)`);
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  for (let i = 0; i < 80; i++) {
    ctx.fillRect(rnd() * w, rnd() * h, rnd() * 30 + 4, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function appendChunkFurniture(
  group: THREE.Group,
  _cx: number,
  _cz: number,
  mats: BackroomsMaterials,
  S: number,
  obstacleBoxes: ObstacleBox[],
  seed: number,
  /** Interior pillars/partitions only — sofas sit flush on perimeter walls, so padded checks must not use wall/trim AABBs. */
  interiorObstacleBoxes: ObstacleBox[],
): number[] {
  const ox = _cx * S;
  const oz = _cz * S;
  const rnd = mulberry32(seed ^ 0xf00dbeef);
  const coll: number[] = [];
  const deskPhones = (group.userData.deskPhones ??= []) as DeskPhoneRecord[];
  deskPhones.length = 0;
  const deskStaticMonitors = (group.userData.deskStaticMonitors ??= []) as DeskStaticMonitorRecord[];
  deskStaticMonitors.length = 0;
  const thoughtProbes = (group.userData.thoughtProbes ??= []) as ThoughtProbe[];
  thoughtProbes.length = 0;

  const obstacles2d = obstacleBoxes.map(boxXZ);
  const interiorObstacles2d = interiorObstacleBoxes.map(boxXZ);
  const placed: Aabb2[] = [];

  const wallObstacles = obstacles2d;

  function hitsWalls(a: Aabb2, pad: number): boolean {
    for (const w of wallObstacles) {
      if (overlaps2D(a, w, pad)) return true;
    }
    return false;
  }

  function hitsInteriorObstacles(a: Aabb2, pad: number): boolean {
    for (const w of interiorObstacles2d) {
      if (overlaps2D(a, w, pad)) return true;
    }
    return false;
  }

  function hitsFurniture(a: Aabb2, pad: number): boolean {
    for (const p of placed) {
      if (overlaps2D(a, p, pad)) return true;
    }
    return false;
  }

  function canPlaceFurniture(a: Aabb2, pad = FURN_PAD): boolean {
    if (a.minX < 0.45 || a.maxX > S - 0.45 || a.minZ < 0.45 || a.maxZ > S - 0.45)
      return false;
    if (inCenterSpawnClear(a, S)) return false;
    if (hitsWalls(a, pad)) return false;
    if (hitsFurniture(a, pad)) return false;
    return true;
  }

  /** Perimeter-wall sofas: skip perimeter wall/trim in padded overlap (they are meant to touch the wall). */
  function canPlaceSofa(a: Aabb2, pad = FURN_PAD + 0.05): boolean {
    /** Sofas sit flush on outer walls (≈ WALL_T inset); do not use interior furniture margin (0.45). */
    const edgeEps = 0.02;
    if (
      a.minX < -edgeEps ||
      a.maxX > S + edgeEps ||
      a.minZ < -edgeEps ||
      a.maxZ > S + edgeEps
    )
      return false;
    if (inCenterSpawnClear(a, S)) return false;
    if (hitsInteriorObstacles(a, pad)) return false;
    if (hitsFurniture(a, FURN_PAD)) return false;
    return true;
  }

  function register(a: Aabb2, y0: number, y1: number): void {
    placed.push(a);
    pushColl(coll, ox, oz, a, y0, y1);
  }

  const woodGeoms: THREE.BufferGeometry[] = [];
  const metalGeoms: THREE.BufferGeometry[] = [];
  const fabricGeoms: THREE.BufferGeometry[] = [];
  const plasticGeoms: THREE.BufferGeometry[] = [];
  const miscGeoms: THREE.BufferGeometry[] = [];
  const deskPaperGeoms: THREE.BufferGeometry[] = [];
  const deskPencilGeoms: THREE.BufferGeometry[] = [];
  const staticMonitorMeshes: THREE.Mesh[] = [];
  const ringingPhoneMeshes: THREE.Object3D[] = [];

  const woodMat = mats.furnitureWood;
  const metalMat = mats.furnitureMetal;
  const fabricMat = mats.furnitureFabric;
  const plasticMat = mats.furniturePlastic;
  const miscMat = mats.furnitureMisc;

  // --- Sofas along perimeter walls: always 1–2 per chunk when a valid slot exists ---
  const sofaWant = 1 + (rnd() < 0.38 ? 1 : 0);
  for (let sofaN = 0; sofaN < sofaWant; sofaN++) {
    const sofaW = 2.31 + rnd() * 0.44;
    const sofaD = 1.1;
    const sofaH = 0.98;
    const seatY = 0.475;
    const backH = 0.525;
    const backT = 0.225;

    const alongList = sofaAlongCandidates(sofaW, S);
    if (alongList.length === 0) continue;

    const wallOrder = [0, 1, 2, 3];
    shuffleInPlace(wallOrder, rnd);

    let placedSofa = false;
    for (const wallPick of wallOrder) {
      if (placedSofa) break;
      const candidates = [...alongList];
      shuffleInPlace(candidates, rnd);
      for (const along of candidates) {
        const a = sofaAabbForWall(wallPick, along, sofaW, sofaD, S);
        if (!a) continue;
        if (!canPlaceSofa(a)) continue;
        register(a, 0, sofaH);
        pushSofaGeoms(fabricGeoms, a, wallPick, seatY, backH, backT);
        const scx = (a.minX + a.maxX) / 2;
        const scz = (a.minZ + a.maxZ) / 2;
        thoughtProbes.push({
          kind: "sofa",
          seed: (seed ^ (sofaN + 1) * 0x9e3779b1) >>> 0,
          x: ox + scx,
          y: 0.65,
          z: oz + scz,
        });
        placedSofa = true;
        break;
      }
    }
  }

  // --- Desks with props ---
  const deskScale = 1.38;
  const numDesks = rnd() < 0.08 ? 0 : rnd() < 0.42 ? 1 : rnd() < 0.82 ? 2 : 1;
  for (let d = 0; d < numDesks; d++) {
    const deskW = (1.25 + rnd() * 0.35) * deskScale;
    const deskD = (0.62 + rnd() * 0.12) * deskScale;
    const deskH = 0.72 * deskScale;
    const rot = Math.floor(rnd() * 4);

    let placedDesk = false;
    for (let attempt = 0; attempt < 55 && !placedDesk; attempt++) {
      const px = 1.8 + rnd() * (S - 3.6);
      const pz = 1.8 + rnd() * (S - 3.6);
      let aDesk: Aabb2;
      if (rot === 0 || rot === 2) {
        aDesk = {
          minX: px - deskW / 2,
          maxX: px + deskW / 2,
          minZ: pz - deskD / 2,
          maxZ: pz + deskD / 2,
        };
      } else {
        aDesk = {
          minX: px - deskD / 2,
          maxX: px + deskD / 2,
          minZ: pz - deskW / 2,
          maxZ: pz + deskW / 2,
        };
      }

      if (!canPlaceFurniture(aDesk)) continue;

      const dHalfX = (aDesk.maxX - aDesk.minX) / 2;
      const dHalfZ = (aDesk.maxZ - aDesk.minZ) / 2;

      const chairW = 0.48 * deskScale;
      const chairD = 0.48 * deskScale;
      const chairH = 0.92 * deskScale;
      const trashR = 0.16 * deskScale;
      const trashH = 0.52 * deskScale;

      const hasChair = rnd() < 0.88;
      const hasTrash = rnd() < 0.62;

      const gap = 0.1 * deskScale;
      let fx = 0;
      let fz = 0;
      if (rot === 0) fz = dHalfZ + chairD / 2 + gap;
      else if (rot === 2) fz = -dHalfZ - chairD / 2 - gap;
      else if (rot === 1) fx = dHalfX + chairD / 2 + gap;
      else fx = -dHalfX - chairD / 2 - gap;

      const chairA: Aabb2 = {
        minX: px + fx - chairW / 2,
        maxX: px + fx + chairW / 2,
        minZ: pz + fz - chairD / 2,
        maxZ: pz + fz + chairD / 2,
      };

      let trashA: Aabb2 | null = null;
      if (hasTrash) {
        let tx = 0;
        let tz = 0;
        const trashGap = 0.06 * deskScale;
        if (rot === 0) {
          tx = -dHalfX - trashR - trashGap;
          tz = dHalfZ * 0.25;
        } else if (rot === 2) {
          tx = dHalfX + trashR + trashGap;
          tz = -dHalfZ * 0.25;
        } else if (rot === 1) {
          tx = -dHalfX * 0.2;
          tz = -dHalfZ - trashR - trashGap;
        } else {
          tx = dHalfX * 0.2;
          tz = dHalfZ + trashR + trashGap;
        }
        trashA = {
          minX: px + tx - trashR,
          maxX: px + tx + trashR,
          minZ: pz + tz - trashR,
          maxZ: pz + tz + trashR,
        };
      }

      const innerPad = 0.06 * deskScale;
      if (hasChair && overlaps2D(chairA, aDesk, innerPad)) continue;
      if (hasChair && !canPlaceFurniture(chairA, innerPad)) continue;
      if (trashA && overlaps2D(trashA, aDesk, innerPad)) continue;
      if (trashA && !canPlaceFurniture(trashA, innerPad)) continue;
      if (hasChair && trashA && overlaps2D(chairA, trashA, FURN_PAD * 0.45))
        continue;

      register(aDesk, 0, deskH);

      const topY = deskH;
      const topT = 0.06 * deskScale;
      const dg = new THREE.BoxGeometry(
        aDesk.maxX - aDesk.minX,
        topT,
        aDesk.maxZ - aDesk.minZ,
      );
      dg.translate(
        (aDesk.minX + aDesk.maxX) / 2,
        topY - topT / 2,
        (aDesk.minZ + aDesk.maxZ) / 2,
      );
      woodGeoms.push(dg);

      const legInset = 0.12 * deskScale;
      const legS = 0.08 * deskScale;
      /* Leg tops meet the underside of the slab (y = deskH − topT), not a shorter stub. */
      const legH = deskH - topT;
      for (const [lx, lz] of [
        [aDesk.minX + legInset, aDesk.minZ + legInset],
        [aDesk.maxX - legInset, aDesk.minZ + legInset],
        [aDesk.minX + legInset, aDesk.maxZ - legInset],
        [aDesk.maxX - legInset, aDesk.maxZ - legInset],
      ] as const) {
        const lg = new THREE.BoxGeometry(legS, legH, legS);
        lg.translate(lx, legH / 2, lz);
        metalGeoms.push(lg);
      }

      if (hasChair) {
        register(chairA, 0, chairH);
        const cxb = (chairA.minX + chairA.maxX) / 2;
        const czb = (chairA.minZ + chairA.maxZ) / 2;
        const seatY = 0.46 * deskScale;
        const seatT = 0.08 * deskScale;
        const backH = 0.52 * deskScale;
        const backT = 0.07 * deskScale;
        const seat = new THREE.BoxGeometry(chairW * 0.92, seatT, chairD * 0.85);
        seat.translate(cxb, seatY, czb);
        fabricGeoms.push(seat);
        /* Back: thin axis points away from desk; X-facing chairs need depth along X, not Z. */
        const backInset = chairD * 0.34;
        let back: THREE.BoxGeometry;
        if (rot === 0) {
          back = new THREE.BoxGeometry(chairW * 0.92, backH, backT);
          back.translate(cxb, seatY + backH / 2, czb + backInset);
        } else if (rot === 2) {
          back = new THREE.BoxGeometry(chairW * 0.92, backH, backT);
          back.translate(cxb, seatY + backH / 2, czb - backInset);
        } else if (rot === 1) {
          back = new THREE.BoxGeometry(backT, backH, chairW * 0.92);
          back.translate(cxb + backInset, seatY + backH / 2, czb);
        } else {
          back = new THREE.BoxGeometry(backT, backH, chairW * 0.92);
          back.translate(cxb - backInset, seatY + backH / 2, czb);
        }
        fabricGeoms.push(back);

        const chairLegInset = 0.055 * deskScale;
        const chairLegS = 0.036 * deskScale;
        const seatBottomY = seatY - seatT / 2;
        const chairLegH = seatBottomY;
        for (const [lx, lz] of [
          [cxb - chairW / 2 + chairLegInset, czb - chairD / 2 + chairLegInset],
          [cxb + chairW / 2 - chairLegInset, czb - chairD / 2 + chairLegInset],
          [cxb - chairW / 2 + chairLegInset, czb + chairD / 2 - chairLegInset],
          [cxb + chairW / 2 - chairLegInset, czb + chairD / 2 - chairLegInset],
        ] as const) {
          const lg = new THREE.BoxGeometry(chairLegS, chairLegH, chairLegS);
          lg.translate(lx, chairLegH / 2, lz);
          woodGeoms.push(lg);
        }
      }

      if (trashA) {
        register(trashA, 0, trashH);
        const txb = (trashA.minX + trashA.maxX) / 2;
        const tzb = (trashA.minZ + trashA.maxZ) / 2;
        const tg = new THREE.CylinderGeometry(trashR * 0.92, trashR * 0.78, trashH, 12);
        tg.translate(txb, trashH / 2, tzb);
        plasticGeoms.push(tg);
      }

      const hasComputer = rnd() < 0.62;
      const hasPhone = rnd() < 0.55;
      const hasPaper = rnd() < 0.62;
      const hasPen = hasPaper && rnd() < 0.75;

      /* Top of the wood slab is y = deskH; prop centers sit half-thickness above that. */
      const deskSurfaceY = deskH;

      if (hasComputer) {
        const monH = 0.34 * deskScale;
        const monW = 0.52 * deskScale;
        const monDepth = 0.04 * deskScale;
        const monRotY =
          rot === 0 ? 0 : rot === 1 ? Math.PI / 2 : rot === 2 ? Math.PI : -Math.PI / 2;

        let monCx: number;
        let monCz: number;
        if (rot === 0) {
          monCx = px + (rnd() - 0.5) * dHalfX * 0.28;
          monCz = pz - dHalfZ * 0.64;
        } else if (rot === 2) {
          monCx = px + (rnd() - 0.5) * dHalfX * 0.28;
          monCz = pz + dHalfZ * 0.64;
        } else if (rot === 1) {
          monCx = px - dHalfX * 0.64;
          monCz = pz + (rnd() - 0.5) * dHalfZ * 0.28;
        } else {
          monCx = px + dHalfX * 0.64;
          monCz = pz + (rnd() - 0.5) * dHalfZ * 0.28;
        }

        const monitorStatic = rnd() < 0.36;
        if (monitorStatic) {
          /* +Z face = screen toward chair (see desk rot / keyboard offset). */
          const bezel = mats.deskMonitorBezel;
          const screen = mats.deskMonitorStaticScreen;
          const faceMats: THREE.MeshStandardMaterial[] = [
            bezel,
            bezel,
            bezel,
            bezel,
            screen,
            bezel,
          ];
          const box = new THREE.BoxGeometry(monW, monH, monDepth);
          const monMesh = new THREE.Mesh(box, faceMats);
          monMesh.rotation.y = monRotY;
          monMesh.position.set(monCx, deskSurfaceY + monH * 0.5, monCz);
          staticMonitorMeshes.push(monMesh);
        } else {
          const mon = new THREE.BoxGeometry(monW, monH, monDepth);
          mon.rotateY(monRotY);
          mon.translate(monCx, deskSurfaceY + monH * 0.5, monCz);
          miscGeoms.push(mon);
        }

        const baseH = 0.06 * deskScale;
        const base = new THREE.BoxGeometry(
          0.14 * deskScale,
          baseH,
          0.12 * deskScale,
        );
        base.rotateY(monRotY);
        base.translate(monCx, deskSurfaceY + baseH * 0.5, monCz);
        metalGeoms.push(base);

        if (monitorStatic) {
          const monSeed =
            (Math.floor(rnd() * 0x1fffffff) ^ seed ^ d * 0xdeadbeef) >>> 0;
          let ax = 0;
          let az = 0;
          if (rot === 0) az = 0.12;
          else if (rot === 2) az = -0.12;
          else if (rot === 1) ax = 0.12;
          else ax = -0.12;
          deskStaticMonitors.push({
            cx: _cx,
            cz: _cz,
            idx: deskStaticMonitors.length,
            x: ox + monCx + ax,
            y: deskSurfaceY + monH * 0.42,
            z: oz + monCz + az,
            seed: monSeed,
          });
        }

        /* Keyboard between monitor (back of desk) and chair — closer to the player than the monitor. */
        const kbW = 0.44 * deskScale;
        const kbD = 0.14 * deskScale;
        const kbT = 0.022 * deskScale;
        const kbGap = 0.2 * deskScale;
        let kbx = monCx;
        let kbz = monCz;
        if (rot === 0) kbz = monCz + kbGap;
        else if (rot === 2) kbz = monCz - kbGap;
        else if (rot === 1) kbx = monCx + kbGap;
        else kbx = monCx - kbGap;

        let kbGeom: THREE.BoxGeometry;
        if (rot === 0 || rot === 2) {
          kbGeom = new THREE.BoxGeometry(kbW, kbT, kbD);
        } else {
          kbGeom = new THREE.BoxGeometry(kbD, kbT, kbW);
        }
        kbGeom.translate(kbx, deskSurfaceY + kbT * 0.5, kbz);
        plasticGeoms.push(kbGeom);

        const keyPitch = 0.038 * deskScale;
        const keyW = 0.032 * deskScale;
        const keyDk = 0.028 * deskScale;
        const keyH = 0.008 * deskScale;
        const keyY = deskSurfaceY + kbT + keyH * 0.5;
        const rowStarts: { ox: number; oz: number; nx: number; nz: number }[] =
          rot === 0 || rot === 2
            ? [
                { ox: -keyPitch * 2.5, oz: -keyPitch * 0.65, nx: 1, nz: 0 },
                { ox: -keyPitch * 2.5, oz: keyPitch * 0.35, nx: 1, nz: 0 },
                { ox: -keyPitch * 2.2, oz: keyPitch * 1.35, nx: 1, nz: 0 },
              ]
            : [
                { ox: -keyPitch * 0.65, oz: -keyPitch * 2.5, nx: 0, nz: 1 },
                { ox: keyPitch * 0.35, oz: -keyPitch * 2.5, nx: 0, nz: 1 },
                { ox: keyPitch * 1.35, oz: -keyPitch * 2.2, nx: 0, nz: 1 },
              ];
        const keyCols = rot === 0 || rot === 2 ? 6 : 5;
        for (const row of rowStarts) {
          for (let i = 0; i < keyCols; i++) {
            const kgx = new THREE.BoxGeometry(keyW, keyH, keyDk);
            kgx.translate(
              kbx + row.ox + i * row.nx * keyPitch,
              keyY,
              kbz + row.oz + i * row.nz * keyPitch,
            );
            plasticGeoms.push(kgx);
          }
        }
      }
      if (hasPhone) {
        const phx = px + dHalfX * 0.5;
        const phz = pz + dHalfZ * 0.45;
        const phoneSeed =
          (Math.floor(rnd() * 0x1fffffff) ^ seed ^ d * 0x9e3779b9) >>> 0;
        const phoneRings = rnd() < 0.62;
        const bw = 0.06 * deskScale;
        const bh = 0.01 * deskScale;
        const bd = 0.11 * deskScale;
        const phy = deskSurfaceY + bh * 0.5;
        if (phoneRings) {
          const phoneGrp = new THREE.Group();
          phoneGrp.position.set(phx, phy, phz);
          const bodyMesh = new THREE.Mesh(
            new THREE.BoxGeometry(bw, bh, bd),
            miscMat,
          );
          phoneGrp.add(bodyMesh);
          const st = 0.0016 * deskScale;
          const screenMesh = new THREE.Mesh(
            new THREE.BoxGeometry(bw * 0.68, st, bd * 0.5),
            mats.deskPhoneRinging,
          );
          screenMesh.position.y = bh * 0.5 + st * 0.5;
          phoneGrp.add(screenMesh);
          ringingPhoneMeshes.push(phoneGrp);
        } else {
          const ph = new THREE.BoxGeometry(bw, bh, bd);
          ph.translate(phx, phy, phz);
          miscGeoms.push(ph);
        }
        deskPhones.push({
          cx: _cx,
          cz: _cz,
          idx: deskPhones.length,
          x: ox + phx,
          y: phy,
          z: oz + phz,
          seed: phoneSeed,
          rings: phoneRings,
        });
      }
      if (hasPaper) {
        const paperT = 0.015 * deskScale;
        const pg = new THREE.BoxGeometry(
          0.22 * deskScale,
          paperT,
          0.28 * deskScale,
        );
        pg.translate(
          px + dHalfX * 0.35,
          deskSurfaceY + paperT * 0.5,
          pz - dHalfZ * 0.15,
        );
        deskPaperGeoms.push(pg);
      }
      if (hasPen) {
        const penH = 0.012 * deskScale;
        const pen = new THREE.BoxGeometry(
          0.14 * deskScale,
          penH,
          0.018 * deskScale,
        );
        pen.translate(
          px + dHalfX * 0.52,
          deskSurfaceY + penH * 0.5,
          pz + dHalfZ * 0.35,
        );
        deskPencilGeoms.push(pen);
      }

      thoughtProbes.push({
        kind: "desk",
        seed: (seed ^ (d + 3) * 0x85ebca6b) >>> 0,
        x: ox + px,
        y: deskH * 0.88,
        z: oz + pz,
      });

      placedDesk = true;
    }
  }

  // --- Filing cabinets (tall metal blocks, random placement) ---
  const numCabinets =
    rnd() < 0.07 ? 0 : rnd() < 0.48 ? 1 : rnd() < 0.82 ? 2 : 3;
  for (let c = 0; c < numCabinets; c++) {
    const cabW = 0.44 + rnd() * 0.1;
    const cabD = 0.52 + rnd() * 0.12;
    const cabH = 1.52 + rnd() * 0.36;
    const rot = Math.floor(rnd() * 4);
    const cabRnd = mulberry32((seed ^ 0xcab1e7ee ^ (c + 1) * 0x85ebca6b) >>> 0);

    let placedCab = false;
    for (let attempt = 0; attempt < 48 && !placedCab; attempt++) {
      const px = 1.65 + cabRnd() * (S - 3.3);
      const pz = 1.65 + cabRnd() * (S - 3.3);
      let aCab: Aabb2;
      if (rot === 0 || rot === 2) {
        aCab = {
          minX: px - cabW / 2,
          maxX: px + cabW / 2,
          minZ: pz - cabD / 2,
          maxZ: pz + cabD / 2,
        };
      } else {
        aCab = {
          minX: px - cabD / 2,
          maxX: px + cabD / 2,
          minZ: pz - cabW / 2,
          maxZ: pz + cabW / 2,
        };
      }
      if (!canPlaceFurniture(aCab)) continue;
      register(aCab, 0, cabH);
      pushFilingCabinetGeoms(metalGeoms, miscGeoms, aCab, cabH, rot, cabRnd);
      placedCab = true;
    }
  }

  // --- Wall photos (no collision; flush on inner wall plane) ---
  const numPhotos = 2 + Math.floor(rnd() * 5);
  const frameMat = mats.pictureFrame.clone();
  pushDisposeMaterial(group, frameMat);
  const inset = WALL_T + 0.022;
  const frameT = 0.052;
  const wallArtMats = mats.wallArtPictureMats;
  const wallHangSlots = (group.userData.wallHangSlots ??= {
    0: [],
    1: [],
    2: [],
    3: [],
  }) as WallHangSlots;

  for (let p = 0; p < numPhotos; p++) {
    const pw = 0.68 + rnd() * 0.52;
    const ph = 0.5 + rnd() * 0.42;
    const photoY = 1.48 + rnd() * 0.38;
    const halfSpanAlong = (pw + 0.08) * 0.5;
    const yLo = photoY - (ph + 0.08) * 0.5;
    const yHi = photoY + (ph + 0.08) * 0.5;

    let wall = 0;
    let along: number | null = null;
    for (const w of wallsOrderedSparseFirst(rnd, wallHangSlots)) {
      const u = sampleAlongWallHang(
        rnd,
        S,
        w,
        halfSpanAlong,
        wallHangSlots,
        yLo,
        yHi,
      );
      if (u !== null) {
        wall = w;
        along = u;
        break;
      }
    }
    if (along === null) continue;

    wallHangSlots[wall]!.push({
      at: along,
      halfSpan: halfSpanAlong,
      yLo,
      yHi,
    });

    const photoSeed = seed + p * 9973 + wall * 131;
    const artIdx =
      wallArtMats.length > 0
        ? Math.floor(mulberry32(photoSeed ^ 0x9e3779b9)() * wallArtMats.length) %
          wallArtMats.length
        : -1;

    let photoMat: THREE.MeshStandardMaterial;
    if (artIdx >= 0) {
      photoMat = wallArtMats[artIdx]!;
    } else {
      const tex = randomPhotoCanvas(photoSeed);
      photoMat = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.78,
        metalness: 0,
        color: new THREE.Color("#ffffff"),
      });
      pushDisposeMaterial(group, photoMat);
    }

    const g = new THREE.Group();

    if (wall === 0) {
      g.position.set(inset + frameT * 0.5, photoY, along);
      g.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(frameT, ph + 0.08, pw + 0.08),
          frameMat,
        ),
      );
      const pict = new THREE.Mesh(
        new THREE.PlaneGeometry(pw * 0.9, ph * 0.88),
        photoMat,
      );
      pict.position.set(frameT * 0.5 + 0.016, 0, 0);
      pict.rotation.y = Math.PI / 2;
      g.add(pict);
    } else if (wall === 1) {
      g.position.set(S - inset - frameT * 0.5, photoY, along);
      g.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(frameT, ph + 0.08, pw + 0.08),
          frameMat,
        ),
      );
      const pict = new THREE.Mesh(
        new THREE.PlaneGeometry(pw * 0.9, ph * 0.88),
        photoMat,
      );
      pict.position.set(-frameT * 0.5 - 0.016, 0, 0);
      pict.rotation.y = -Math.PI / 2;
      g.add(pict);
    } else if (wall === 2) {
      g.position.set(along, photoY, inset + frameT * 0.5);
      g.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(pw + 0.08, ph + 0.08, frameT),
          frameMat,
        ),
      );
      const pict = new THREE.Mesh(
        new THREE.PlaneGeometry(pw * 0.9, ph * 0.88),
        photoMat,
      );
      pict.position.set(0, 0, frameT * 0.5 + 0.016);
      g.add(pict);
    } else {
      g.position.set(along, photoY, S - inset - frameT * 0.5);
      g.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(pw + 0.08, ph + 0.08, frameT),
          frameMat,
        ),
      );
      const pict = new THREE.Mesh(
        new THREE.PlaneGeometry(pw * 0.9, ph * 0.88),
        photoMat,
      );
      pict.position.set(0, 0, -frameT * 0.5 - 0.016);
      pict.rotation.y = Math.PI;
      g.add(pict);
    }

    group.add(g);
    thoughtProbes.push({
      kind: "picture",
      seed: photoSeed >>> 0,
      x: ox + g.position.x,
      y: g.position.y,
      z: oz + g.position.z,
    });
  }

  const fg = new THREE.Group();
  fg.name = "furniture";
  if (woodGeoms.length) fg.add(mergeFromGeoms(woodGeoms, woodMat));
  if (metalGeoms.length) fg.add(mergeFromGeoms(metalGeoms, metalMat));
  if (fabricGeoms.length) fg.add(mergeFromGeoms(fabricGeoms, fabricMat));
  if (plasticGeoms.length) fg.add(mergeFromGeoms(plasticGeoms, plasticMat));
  if (deskPaperGeoms.length) {
    fg.add(mergeFromGeoms(deskPaperGeoms, mats.deskPaper));
  }
  if (deskPencilGeoms.length) {
    fg.add(mergeFromGeoms(deskPencilGeoms, mats.deskPencil));
  }
  if (miscGeoms.length) fg.add(mergeFromGeoms(miscGeoms, miscMat));
  for (const sm of staticMonitorMeshes) fg.add(sm);
  for (const pm of ringingPhoneMeshes) fg.add(pm);
  if (fg.children.length) group.add(fg);

  return coll;
}
