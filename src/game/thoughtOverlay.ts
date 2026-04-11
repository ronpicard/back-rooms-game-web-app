import * as THREE from "three";
import {
  deskPhoneShouldRing,
  type DeskPhoneRecord,
} from "./deskPhoneRing";

export type ThoughtProbeKind = "picture" | "desk" | "mirror" | "sofa";

/** World-space point for interior monologue triggers. */
export type ThoughtProbe = {
  kind: ThoughtProbeKind;
  seed: number;
  x: number;
  y: number;
  z: number;
};

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rnd: () => number, lines: readonly T[]): T {
  return lines[Math.floor(rnd() * lines.length)]!;
}

function probeKey(p: ThoughtProbe): string {
  return `${p.kind}:${p.seed}:${p.x.toFixed(2)}:${p.z.toFixed(2)}`;
}

function phoneKey(p: DeskPhoneRecord): string {
  return `phone:${p.cx},${p.cz},${p.idx}`;
}

const PICTURE_LINES = [
  "That picture is kind of interesting.",
  "Weird photo. Why would that be here?",
  "The frame looks real. The image doesn't.",
  "I've walked past a hundred of these.",
  "Something about this one feels off.",
  "Just office art. Nothing special.",
  "Who even picked this?",
  "I keep staring at it. I should stop.",
] as const;

const DESK_LINES = [
  "Another desk.",
  "Someone must work here. Or worked here.",
  "Papers, dust, silence.",
  "Empty chair. Empty day.",
  "Same laminate, same scratches.",
  "Feels like I'm trespassing.",
  "I half expect a nameplate.",
] as const;

const SOFA_LINES = [
  "A couch. In an office hallway.",
  "I don't want to sit down.",
  "Who rests here?",
  "The fabric's worn thin.",
  "Another waiting area that never waited for anyone.",
] as const;

const MIRROR_LINES = [
  "The mirror feels wrong.",
  "My reflection looks… off.",
  "This is creepy.",
  "I shouldn't keep looking.",
  "The glass is too still.",
  "Something about staring back at myself here is unbearable.",
] as const;

const PHONE_RING_LINES = [
  "A phone is ringing.",
  "Who's calling?",
  "That sound cuts through the hum.",
  "Someone must be trying to reach… someone.",
  "I can hear it ringing.",
  "Should I answer? …No.",
  "The ringtone doesn't belong here.",
] as const;

const PHONE_IDLE_LINES = [
  "A desk phone. Silent for now.",
  "The handset's heavy just to look at.",
  "I wonder what would happen if I picked up.",
  "Old plastic and old promises.",
] as const;

const AMBIENT_LINES = [
  "Something about this place isn't right.",
  "How do I get out of here?",
  "The air tastes like fluorescent light.",
  "I've been walking too long.",
  "This can't be the whole building.",
  "My skin's crawling.",
  "I don't remember the last door that led outside.",
  "The corridors never end.",
  "I need to find stairs. Or anything.",
  "It feels like the layout is lying to me.",
] as const;

const ENTER_R = 2.75;
const EXIT_R = 3.35;
const MIRROR_ENTER = 2.95;
const MIRROR_EXIT = 3.55;
const MIRROR_MIN_DOT = 0.4;
const PHONE_RING_R = 5.2;
const PHONE_IDLE_R = 1.85;

function exitRadiusForSticky(key: string): number {
  if (key.startsWith("mirror:")) return MIRROR_EXIT;
  if (key.endsWith(":ring")) return PHONE_RING_R + 0.95;
  if (key.endsWith(":idle")) return PHONE_IDLE_R + 0.55;
  return EXIT_R;
}

export class ThoughtOverlay {
  private readonly forward = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();

  private stickyKey: string | null = null;
  private stickyText = "";
  /** Priority of the active sticky line (for pre-emption by mirrors / phones). */
  private stickyPri = 0;

  private ambientCountdown = 8 + Math.random() * 14;
  private ambientLine = "";
  private ambientTimeLeft = 0;

  reset(): void {
    this.stickyKey = null;
    this.stickyText = "";
    this.stickyPri = 0;
    this.ambientCountdown = 8 + Math.random() * 14;
    this.ambientLine = "";
    this.ambientTimeLeft = 0;
  }

  update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    probes: readonly ThoughtProbe[],
    phones: readonly DeskPhoneRecord[],
    timeSec: number,
    el: HTMLElement,
    enabled: boolean,
  ): void {
    if (!enabled) {
      el.textContent = "";
      el.classList.add("thought-hidden");
      this.stickyKey = null;
      this.stickyText = "";
      this.stickyPri = 0;
      this.ambientTimeLeft = 0;
      return;
    }

    el.classList.remove("thought-hidden");

    camera.getWorldDirection(this.forward);
    const px = camera.position.x;
    const py = camera.position.y;
    const pz = camera.position.z;

    type Cand = { key: string; dist: number; text: string; pri: number };
    const cands: Cand[] = [];

    for (const p of probes) {
      if (p.kind === "mirror") {
        const dx = p.x - px;
        const dy = p.y - py;
        const dz = p.z - pz;
        const dist = Math.hypot(dx, dy * 0.45, dz);
        if (dist > MIRROR_EXIT + 0.2) continue;
        this.toTarget.set(dx, dy, dz);
        const len = this.toTarget.length();
        if (len < 1e-4) continue;
        this.toTarget.multiplyScalar(1 / len);
        const facing = this.forward.dot(this.toTarget);
        if (facing < MIRROR_MIN_DOT * 0.85 && dist > MIRROR_ENTER) continue;
        const rnd = mulberry32(p.seed ^ 0x4d724f52);
        void rnd();
        cands.push({
          key: probeKey(p),
          dist,
          text: pick(rnd, MIRROR_LINES),
          pri: 120,
        });
        continue;
      }

      const dx = p.x - px;
      const dy = p.y - py;
      const dz = p.z - pz;
      const dist = Math.hypot(dx, dy * 0.5, dz);
      if (dist > EXIT_R + 0.25) continue;

      const rnd = mulberry32(p.seed ^ 0x8b21c3a1);
      void rnd();
      let text: string;
      let pri: number;
      if (p.kind === "picture") {
        text = pick(rnd, PICTURE_LINES);
        pri = 55;
      } else if (p.kind === "desk") {
        text = pick(rnd, DESK_LINES);
        pri = 50;
      } else {
        text = pick(rnd, SOFA_LINES);
        pri = 45;
      }
      cands.push({ key: probeKey(p), dist, text, pri });
    }

    for (const ph of phones) {
      const dx = ph.x - px;
      const dy = ph.y - py;
      const dz = ph.z - pz;
      const dist = Math.hypot(dx, dy, dz);
      const ringing = deskPhoneShouldRing(ph.seed, timeSec);
      if (ringing && dist <= PHONE_RING_R) {
        const rnd = mulberry32(ph.seed ^ 0x1d951f);
        void rnd();
        cands.push({
          key: phoneKey(ph) + ":ring",
          dist,
          text: pick(rnd, PHONE_RING_LINES),
          pri: 100,
        });
      } else if (!ringing && dist <= PHONE_IDLE_R) {
        const rnd = mulberry32(ph.seed ^ 0x71e042);
        void rnd();
        cands.push({
          key: phoneKey(ph) + ":idle",
          dist,
          text: pick(rnd, PHONE_IDLE_LINES),
          pri: 60,
        });
      }
    }

    let best: Cand | null = null;
    for (const c of cands) {
      if (!best || c.pri > best.pri || (c.pri === best.pri && c.dist < best.dist)) {
        best = c;
      }
    }

    function enterRadiusForCand(c: Cand): number {
      if (c.pri >= 115) return MIRROR_ENTER;
      if (c.pri >= 95) return PHONE_RING_R;
      if (c.pri >= 58) return PHONE_IDLE_R;
      return ENTER_R;
    }

    if (
      this.stickyKey &&
      best &&
      best.pri > this.stickyPri + 6 &&
      best.dist <= enterRadiusForCand(best)
    ) {
      this.stickyKey = null;
      this.stickyText = "";
      this.stickyPri = 0;
    }

    if (this.stickyKey?.endsWith(":ring")) {
      const m = this.stickyKey.match(/^phone:(-?\d+),(-?\d+),(\d+):ring$/);
      if (m) {
        const cx = Number(m[1]);
        const cz = Number(m[2]);
        const idx = Number(m[3]);
        const ph = phones.find(
          (p) => p.cx === cx && p.cz === cz && p.idx === idx,
        );
        if (!ph || !deskPhoneShouldRing(ph.seed, timeSec)) {
          this.stickyKey = null;
          this.stickyText = "";
          this.stickyPri = 0;
        }
      }
    }

    let useProximity = false;

    const stickyDist = (): number | null => {
      if (!this.stickyKey) return null;
      const mirrorP = probes.find(
        (pr) => pr.kind === "mirror" && probeKey(pr) === this.stickyKey,
      );
      if (mirrorP) {
        const dx = mirrorP.x - px;
        const dy = mirrorP.y - py;
        const dz = mirrorP.z - pz;
        return Math.hypot(dx, dy * 0.45, dz);
      }
      const pic = probes.find((pr) => probeKey(pr) === this.stickyKey);
      if (pic) {
        const dx = pic.x - px;
        const dy = pic.y - py;
        const dz = pic.z - pz;
        return Math.hypot(dx, dy * 0.5, dz);
      }
      const phM = this.stickyKey.match(/^phone:(-?\d+),(-?\d+),(\d+):(ring|idle)$/);
      if (phM) {
        const cx = Number(phM[1]);
        const cz = Number(phM[2]);
        const idx = Number(phM[3]);
        const ph = phones.find((p) => p.cx === cx && p.cz === cz && p.idx === idx);
        if (ph) {
          return Math.hypot(ph.x - px, ph.y - py, ph.z - pz);
        }
      }
      return null;
    };

    if (this.stickyKey) {
      const d = stickyDist();
      const exitR = exitRadiusForSticky(this.stickyKey);
      if (d !== null && d <= exitR) {
        useProximity = true;
        el.textContent = this.stickyText;
      } else if (d !== null && d > exitR) {
        this.stickyKey = null;
        this.stickyText = "";
        this.stickyPri = 0;
      } else {
        this.stickyKey = null;
        this.stickyText = "";
        this.stickyPri = 0;
      }
    }

    if (!useProximity && best) {
      const enter = enterRadiusForCand(best);
      if (best.dist <= enter) {
        this.stickyKey = best.key;
        this.stickyText = best.text;
        this.stickyPri = best.pri;
        el.textContent = best.text;
        useProximity = true;
        this.ambientTimeLeft = 0;
      }
    }

    if (!useProximity) {
      if (this.ambientTimeLeft > 0) {
        this.ambientTimeLeft -= dt;
        el.textContent = this.ambientLine;
        if (this.ambientTimeLeft <= 0) {
          this.ambientLine = "";
          this.ambientCountdown = 14 + Math.random() * 28;
        }
      } else {
        this.ambientCountdown -= dt;
        if (this.ambientCountdown <= 0) {
          const rnd = mulberry32((timeSec * 1000) ^ (px * 1e4 + pz * 1e3));
          void rnd();
          this.ambientLine = pick(rnd, AMBIENT_LINES);
          this.ambientTimeLeft = 4.2 + Math.random() * 3.8;
          this.ambientCountdown = 16 + Math.random() * 32;
          el.textContent = this.ambientLine;
        } else {
          el.textContent = "";
        }
      }
    }
  }
}
