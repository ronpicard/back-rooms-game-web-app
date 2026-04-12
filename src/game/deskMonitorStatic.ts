import * as THREE from "three";

/** Desk CRT with “dead channel” static — plays looped hiss when the player is nearby. */
export type DeskStaticMonitorRecord = {
  cx: number;
  cz: number;
  idx: number;
  x: number;
  y: number;
  z: number;
  seed: number;
};

type ActiveVoice = {
  src: AudioBufferSourceNode;
  hp: BiquadFilterNode;
  bp: BiquadFilterNode;
  gain: GainNode;
  panner: PannerNode;
};

function createTvStaticBuffer(ctx: AudioContext): AudioBuffer {
  const dur = 0.34;
  const n = Math.ceil(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let leak = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    leak = leak * 0.78 + w * 0.22;
    const crackle = Math.sin(i * 0.11) * 0.08 * (Math.random() > 0.92 ? 1 : 0);
    d[i] = Math.max(-1, Math.min(1, leak * 1.05 + crackle));
  }
  return buf;
}

/**
 * Positional TV-static loops for dead monitors (starts only when player is within range).
 */
export class MonitorStaticNoiseManager {
  private readonly voices = new Map<string, ActiveVoice>();
  private staticBuf: AudioBuffer | null = null;
  private readonly tmpForward = new THREE.Vector3();

  constructor(
    private readonly ctx: AudioContext,
    private readonly out: GainNode,
  ) {}

  private getBuffer(): AudioBuffer {
    if (!this.staticBuf) this.staticBuf = createTvStaticBuffer(this.ctx);
    return this.staticBuf;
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

  private key(p: DeskStaticMonitorRecord): string {
    return `${p.cx},${p.cz},${p.idx}`;
  }

  private startVoice(k: string, p: DeskStaticMonitorRecord): void {
    const ctx = this.ctx;
    if (ctx.state !== "running") return;

    const buf = this.getBuffer();
    const panner = ctx.createPanner();
    panner.panningModel = "HRTF";
    panner.distanceModel = "inverse";
    panner.refDistance = 0.42;
    panner.maxDistance = 18;
    panner.rolloffFactor = 1.15;
    panner.coneInnerAngle = 360;

    if (panner.positionX) {
      panner.positionX.value = p.x;
      panner.positionY.value = p.y;
      panner.positionZ.value = p.z;
    } else {
      panner.setPosition(p.x, p.y, p.z);
    }

    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 380;
    hp.Q.value = 0.45;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2400;
    bp.Q.value = 0.55;

    const gain = ctx.createGain();
    const t0 = ctx.currentTime;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(0.7, t0 + 0.08);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    src.connect(hp);
    hp.connect(bp);
    bp.connect(gain);
    gain.connect(panner);
    panner.connect(this.out);
    src.start(t0);

    this.voices.set(k, { src, hp, bp, gain, panner });
  }

  private stopVoice(v: ActiveVoice): void {
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    try {
      v.gain.gain.cancelScheduledValues(t0);
      v.gain.gain.setValueAtTime(v.gain.gain.value, t0);
      v.gain.gain.linearRampToValueAtTime(0.0001, t0 + 0.1);
      v.src.stop(t0 + 0.14);
    } catch {
      try {
        v.src.stop();
      } catch {
        /* ignore */
      }
    }
    v.src.disconnect();
    v.hp.disconnect();
    v.bp.disconnect();
    v.gain.disconnect();
    v.panner.disconnect();
  }

  update(monitors: readonly DeskStaticMonitorRecord[], camera: THREE.Camera): void {
    if (this.ctx.state !== "running") return;

    this.syncListener(camera);

    const want = new Set<string>();
    const maxSpawnDist = 10.5;

    for (const p of monitors) {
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
    this.staticBuf = null;
  }
}
