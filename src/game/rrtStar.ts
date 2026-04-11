/** Minimal 2D RRT* for navigation around axis-aligned obstacles (XZ). */

export type Vec2 = { x: number; z: number };

export type Rect2 = { minX: number; maxX: number; minZ: number; maxZ: number };

function inflate(r: Rect2, margin: number): Rect2 {
  return {
    minX: r.minX - margin,
    maxX: r.maxX + margin,
    minZ: r.minZ - margin,
    maxZ: r.maxZ + margin,
  };
}

function pointInRects(p: Vec2, rects: readonly Rect2[]): boolean {
  for (const b of rects) {
    if (p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ)
      return true;
  }
  return false;
}

function segmentHitsRects(
  a: Vec2,
  b: Vec2,
  rects: readonly Rect2[],
  minSteps: number,
  maxSteps: number,
): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.min(
    maxSteps,
    Math.max(minSteps, Math.ceil(len * 4.2)),
  );
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
    if (pointInRects(p, rects)) return true;
  }
  return false;
}

function distSq(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

function steer(from: Vec2, to: Vec2, len: number): Vec2 {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return { ...from };
  const s = Math.min(len, d);
  return { x: from.x + (dx / d) * s, z: from.z + (dz / d) * s };
}

type Node = { x: number; z: number; parent: number; cost: number };

/**
 * Returns a short polyline from `start` toward `goal` (first segment useful as steering target).
 * `obstacles` are world-space XZ rectangles; inflated by `agentRadius`.
 */
export function planRRTStarPath(
  start: Vec2,
  goal: Vec2,
  obstacles: readonly Rect2[],
  bounds: Rect2,
  agentRadius: number,
  opts?: {
    maxIter?: number;
    step?: number;
    goalBias?: number;
    goalReach?: number;
    rewireR?: number;
    /** Extra inflation beyond `agentRadius` so planned centerline stays clear of clipping (m). */
    clearanceMargin?: number;
    segmentCheckMin?: number;
    segmentCheckMax?: number;
  },
): Vec2[] {
  const maxIter = opts?.maxIter ?? 450;
  const step = opts?.step ?? 1.35;
  const goalBias = opts?.goalBias ?? 0.12;
  const goalReach = opts?.goalReach ?? 1.15;
  const rewireR = opts?.rewireR ?? 2.8;
  const clearanceMargin = opts?.clearanceMargin ?? 0.34;
  const segMin = opts?.segmentCheckMin ?? 28;
  const segMax = opts?.segmentCheckMax ?? 64;

  const inflated = obstacles.map((o) =>
    inflate(o, agentRadius + clearanceMargin),
  );
  const nodes: Node[] = [{ x: start.x, z: start.z, parent: -1, cost: 0 }];

  const sampleFree = (): Vec2 => {
    for (let k = 0; k < 30; k++) {
      const x = bounds.minX + Math.random() * (bounds.maxX - bounds.minX);
      const z = bounds.minZ + Math.random() * (bounds.maxZ - bounds.minZ);
      const p = { x, z };
      if (!pointInRects(p, inflated)) return p;
    }
    return { x: goal.x, z: goal.z };
  };

  let goalIdx = -1;

  for (let it = 0; it < maxIter; it++) {
    const sample =
      Math.random() < goalBias ? { x: goal.x, z: goal.z } : sampleFree();

    let nearest = 0;
    let bestD = distSq(sample, nodes[0]!);
    for (let i = 1; i < nodes.length; i++) {
      const d = distSq(sample, nodes[i]!);
      if (d < bestD) {
        bestD = d;
        nearest = i;
      }
    }

    const n = nodes[nearest]!;
    const newP = steer(n, sample, step);
    if (pointInRects(newP, inflated)) continue;
    if (segmentHitsRects(n, newP, inflated, segMin, segMax)) continue;

    const nearIdx: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      if (distSq(newP, nodes[i]!) <= rewireR * rewireR) nearIdx.push(i);
    }

    let parent = nearest;
    let bestCost = n.cost + Math.sqrt(distSq(n, newP));
    for (const j of nearIdx) {
      const nj = nodes[j]!;
      const c = nj.cost + Math.sqrt(distSq(nj, newP));
      if (c < bestCost && !segmentHitsRects(nj, newP, inflated, segMin, segMax)) {
        bestCost = c;
        parent = j;
      }
    }

    const newI = nodes.length;
    nodes.push({
      x: newP.x,
      z: newP.z,
      parent,
      cost: bestCost,
    });

    for (const j of nearIdx) {
      if (j === parent) continue;
      const nj = nodes[j]!;
      const alt = bestCost + Math.sqrt(distSq(newP, nj));
      if (
        alt + 1e-4 < nj.cost &&
        !segmentHitsRects(newP, nj, inflated, segMin, segMax)
      ) {
        nodes[j] = { ...nj, parent: newI, cost: alt };
      }
    }

    if (Math.sqrt(distSq(newP, goal)) < goalReach) {
      goalIdx = newI;
      break;
    }
  }

  if (goalIdx < 0) {
    let best = 0;
    let bestG = distSq(nodes[0]!, goal);
    for (let i = 1; i < nodes.length; i++) {
      const g = distSq(nodes[i]!, goal);
      if (g < bestG) {
        bestG = g;
        best = i;
      }
    }
    goalIdx = best;
  }

  const path: Vec2[] = [];
  let cur = goalIdx;
  while (cur >= 0) {
    const node = nodes[cur]!;
    path.push({ x: node.x, z: node.z });
    cur = node.parent;
  }
  path.reverse();

  if (path.length === 0) return [start, goal];
  const last = path[path.length - 1]!;
  if (
    distSq(last, goal) > 0.04 &&
    !segmentHitsRects(last, goal, inflated, segMin, segMax)
  ) {
    path.push({ x: goal.x, z: goal.z });
  }
  return path;
}
