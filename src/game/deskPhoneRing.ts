import * as THREE from "three";

/** One desk phone placed in a chunk; world-space position for audio. */
export type DeskPhoneRecord = {
  cx: number;
  cz: number;
  idx: number;
  x: number;
  y: number;
  z: number;
  seed: number;
};

function mulberry32(seed: number): () => number {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic “sometimes” ring: short bursts separated by quiet gaps. */
export function deskPhoneShouldRing(seed: number, tSec: number): boolean {
  const rnd = mulberry32(seed ^ 0x2f8b13c9);
  void rnd();
  const period = 26 + rnd() * 32;
  const ringLen = 3.2 + rnd() * 4.8;
  const phase = rnd() * period;
  const u = (tSec + phase) % period;
  return u < ringLen;
}

function createOfficeRingBuffer(ctx: AudioContext): AudioBuffer {
  const dur = 0.52;
  const n = Math.ceil(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  const sr = ctx.sampleRate;
  const w1 = (2 * Math.PI * 520) / sr;
  const w2 = (2 * Math.PI * 680) / sr;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const cadence = Math.sin(2 * Math.PI * 2.05 * t);
    const burst = cadence > -0.15 ? 1 : 0.12;
    const wobble = 0.42 + 0.58 * Math.abs(Math.sin(2 * Math.PI * 5.2 * t));
    const tone =
      Math.sin(w1 * i) * 0.52 + Math.sin(w2 * i) * 0.48 + Math.sin(w1 * 2 * i) * 0.08;
    d[i] = Math.max(-1, Math.min(1, tone * burst * wobble * 0.38));
  }
  return buf;
}

type ActiveVoice = {
  src: AudioBufferSourceNode;
  panner: PannerNode;
  gain: GainNode;
  buf: AudioBuffer;
};

/**
 * Positional desk-phone ringers: Web Audio panners + looping dual-tone buffer.
 * Fades naturally with distance via panner settings; only spawns voices while ringing.
 */
export class DeskPhoneRingManager {
  private readonly voices = new Map<string, ActiveVoice>();
  private ringBuf: AudioBuffer | null = null;
  private readonly tmpForward = new THREE.Vector3();

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: GainNode,
  ) {}

  private getBuffer(): AudioBuffer {
    if (!this.ringBuf) this.ringBuf = createOfficeRingBuffer(this.ctx);
    return this.ringBuf;
  }

  private syncListener(camera: THREE.Camera): void {
    const L = this.ctx.listener;
    const p = camera.position;
    if (L.positionX) {
      L.positionX.value = p.x;
      L.positionY.value = p.y;
      L.positionZ.value = p.z;
    } else {
      L.setPosition(p.x, p.y, p.z);
    }

    camera.getWorldDirection(this.tmpForward);
    const f = this.tmpForward;
    if (L.forwardX) {
      L.forwardX.value = f.x;
      L.forwardY.value = f.y;
      L.forwardZ.value = f.z;
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    } else {
      L.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  private key(p: DeskPhoneRecord): string {
    return `${p.cx},${p.cz},${p.idx}`;
  }

  private startVoice(k: string, p: DeskPhoneRecord): void {
    const ctx = this.ctx;
    if (ctx.state !== "running") return;

    const buf = this.getBuffer();
    const panner = ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 0.55;
    panner.maxDistance = 22;
    panner.rolloffFactor = 1.35;
    panner.coneInnerAngle = 360;

    if (panner.positionX) {
      panner.positionX.value = p.x;
      panner.positionY.value = p.y;
      panner.positionZ.value = p.z;
    } else {
      panner.setPosition(p.x, p.y, p.z);
    }

    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.92, t0 + 0.06);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    src.connect(gain);
    gain.connect(panner);
    panner.connect(this.out);
    src.start(t0);

    this.voices.set(k, { src, panner, gain, buf });
  }

  private stopVoice(v: ActiveVoice): void {
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    try {
      v.gain.gain.cancelScheduledValues(t0);
      v.gain.gain.setValueAtTime(v.gain.gain.value, t0);
      v.gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.12);
      v.src.stop(t0 + 0.16);
    } catch {
      try {
        v.src.stop();
      } catch {
        /* already stopped */
      }
    }
    v.src.disconnect();
    v.gain.disconnect();
    v.panner.disconnect();
  }

  /**
   * Call each frame after chunks are updated. Starts/stops ringers from `phones`.
   */
  update(phones: readonly DeskPhoneRecord[], camera: THREE.Camera, timeSec: number): void {
    if (this.ctx.state !== "running") return;

    this.syncListener(camera);

    const want = new Set<string>();
    const maxSpawnDist = 26;

    for (const p of phones) {
      if (!deskPhoneShouldRing(p.seed, timeSec)) continue;
      const dx = camera.position.x - p.x;
      const dy = camera.position.y - p.y;
      const dz = camera.position.z - p.z;
      if (dx * dx + dy * dy + dz * dz > maxSpawnDist * maxSpawnDist) continue;

      const k = this.key(p);
      want.add(k);
      const ex = this.voices.get(k);
      if (ex) {
        if (ex.panner.positionX) {
          ex.panner.positionX.value = p.x;
          ex.panner.positionY.value = p.y;
          ex.panner.positionZ.value = p.z;
        } else {
          ex.panner.setPosition(p.x, p.y, p.z);
        }
      } else {
        this.startVoice(k, p);
      }
    }

    for (const [k, v] of [...this.voices.entries()]) {
      if (!want.has(k)) {
        this.stopVoice(v);
        this.voices.delete(k);
      }
    }
  }

  dispose(): void {
    for (const v of this.voices.values()) this.stopVoice(v);
    this.voices.clear();
    this.ringBuf = null;
  }
}
