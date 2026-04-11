/**
 * Procedural “empty office” ambience: fluorescent-style hum, damp HVAC air,
 * faint electrical hiss, soft ceiling-fan air wash, and irregular light-ballast dips.
 * Web Audio requires a user gesture — start after pointer lock.
 */

import * as THREE from "three";
import {
  DeskPhoneRingManager,
  type DeskPhoneRecord,
} from "./deskPhoneRing";

function getAudioContextCtor(): typeof AudioContext {
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? AudioContext;
}

function createDampedNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const n = Math.ceil(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let leak = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    leak = leak * 0.968 + w * 0.028;
    d[i] = Math.max(-1, Math.min(1, leak * 1.85));
  }
  return buf;
}

/** Soft, low-frequency air wash for ceiling-fan loop (smooth, not harsh HVAC). */
function createFanNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
  const n = Math.ceil(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let leak = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    leak = leak * 0.94 + w * 0.048;
    d[i] = Math.max(-1, Math.min(1, leak * 1.55));
  }
  return buf;
}

/** Default slider position (0–1); paired with OUTPUT_GAIN_CAP for ~50% Mac volume comfort. */
export const DEFAULT_VOLUME_01 = 0.5;

/**
 * Effective linear gain after the volume slider (before `AudioContext.destination`).
 * With OS volume ~50% and slider ~50%, total level stays listenable without peaking hot.
 */
const OUTPUT_GAIN_CAP = 0.92;

export class BackroomsAmbience {
  private ctx: AudioContext | null = null;
  private envelopeGain: GainNode | null = null;
  private userGain: GainNode | null = null;
  private humGain: GainNode | null = null;
  private oscillators: OscillatorNode[] = [];
  private wobbleTarget: OscillatorNode | null = null;
  private readonly intervals: number[] = [];
  private graphBuilt = false;
  /** Footsteps mix into the same envelope + master gain as ambience (volume / mute). */
  private footstepMaster: GainNode | null = null;
  private deskPhoneRings: DeskPhoneRingManager | null = null;

  private fanNoiseOut: AudioNode | null = null;
  private fanPerLocationGains: GainNode[] = [];
  private fanSum: GainNode | null = null;

  /** Extra buses (Level 1 horror) mixed before the master envelope. */
  private horrorSink: GainNode | null = null;

  private volume01 = DEFAULT_VOLUME_01;
  private muted = false;

  getVolume01(): number {
    return this.volume01;
  }

  getMuted(): boolean {
    return this.muted;
  }

  setVolume01(value: number): void {
    this.volume01 = Math.max(0, Math.min(1, value));
    this.applyUserOutput();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyUserOutput();
  }

  toggleMuted(): void {
    this.muted = !this.muted;
    this.applyUserOutput();
  }

  private applyUserOutput(): void {
    if (!this.userGain || !this.ctx) return;
    const t = this.ctx.currentTime;
    const linear = this.muted ? 0 : this.volume01 * OUTPUT_GAIN_CAP;
    this.userGain.gain.cancelScheduledValues(t);
    this.userGain.gain.setTargetAtTime(linear, t, 0.035);
  }

  /**
   * Routes Level 1 horror audio through the same volume / mute / envelope as ambience.
   * Safe to call once after `start()`; the layer no-ops if the graph is not ready.
   */
  prepareLevel1Horror(layer: {
    attach(ctx: AudioContext, destination: AudioNode): void;
  }): void {
    if (!this.ctx || !this.horrorSink) return;
    layer.attach(this.ctx, this.horrorSink);
  }

  start(): void {
    const Ctor = getAudioContextCtor();
    if (!this.ctx) {
      this.ctx = new Ctor();
    }
    const ctx = this.ctx;

    if (!this.graphBuilt) {
      this.buildGraph(ctx);
      this.graphBuilt = true;
    }

    void ctx.resume();
    const t = ctx.currentTime;
    this.envelopeGain!.gain.cancelScheduledValues(t);
    const ev = Math.max(0.0001, this.envelopeGain!.gain.value);
    this.envelopeGain!.gain.setValueAtTime(ev, t);
    this.envelopeGain!.gain.linearRampToValueAtTime(1, t + 1.15);
    this.applyUserOutput();

    this.beginModulation(ctx);
  }

  /** Short carpet-style footstep; no-op until `start()` has run and context is running. */
  playFootstep(sprint: boolean): void {
    if (!this.ctx || !this.footstepMaster) return;
    const ctx = this.ctx;
    if (ctx.state !== "running") return;

    const t0 = ctx.currentTime;
    const dur = sprint ? 0.04 : 0.052;
    const n = Math.max(1, Math.ceil(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let leak = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      leak = leak * 0.86 + w * 0.14;
      d[i] = Math.max(-1, Math.min(1, leak * 1.55));
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = sprint
      ? 580 + Math.random() * 200
      : 400 + Math.random() * 170;
    bp.Q.value = 0.92;

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = sprint ? 3200 : 2400;
    lp.Q.value = 0.65;

    const g = ctx.createGain();
    const peak = sprint ? 0.38 : 0.31;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + 0.007);
    g.gain.exponentialRampToValueAtTime(0.002, t0 + dur);

    src.connect(bp);
    bp.connect(lp);
    lp.connect(g);
    g.connect(this.footstepMaster);
    src.start(t0);
    src.stop(t0 + dur + 0.018);
  }

  /** Short “cha-ching” register stinger when picking up the key (same bus as footsteps). */
  playKeyChaChing(): void {
    if (!this.ctx || !this.footstepMaster) return;
    const ctx = this.ctx;
    if (ctx.state !== "running") return;

    const t0 = ctx.currentTime;
    const ring = (freq: number, delay: number, peak: number, decay: number): void => {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.setValueAtTime(freq, t0 + delay);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0 + delay);
      g.gain.exponentialRampToValueAtTime(peak, t0 + delay + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + decay);
      o.connect(g);
      g.connect(this.footstepMaster!);
      o.start(t0 + delay);
      o.stop(t0 + delay + decay + 0.04);
    };

    ring(1318, 0, 0.18, 0.32);
    ring(1760, 0.055, 0.14, 0.28);
    ring(2093, 0.11, 0.09, 0.22);

    const click = ctx.createBufferSource();
    const n = Math.max(1, Math.ceil(ctx.sampleRate * 0.028));
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.22)) * 0.55;
    }
    click.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = "highpass";
    bp.frequency.value = 900;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0.0001, t0);
    cg.gain.linearRampToValueAtTime(0.09, t0 + 0.004);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
    click.connect(bp);
    bp.connect(cg);
    cg.connect(this.footstepMaster);
    click.start(t0);
    click.stop(t0 + 0.06);
  }

  /** Positional desk-phone rings; no-op until `start()` and context running. */
  updateDeskPhones(
    phones: readonly DeskPhoneRecord[],
    camera: THREE.Camera,
  ): void {
    this.deskPhoneRings?.update(phones, camera);
  }

  /** Fade out and suspend (optional; pointer unlock no longer calls this by default). */
  stop(): void {
    for (const id of this.intervals) {
      window.clearInterval(id);
    }
    this.intervals.length = 0;

    this.deskPhoneRings?.dispose();

    if (!this.ctx || !this.envelopeGain) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    this.envelopeGain.gain.cancelScheduledValues(t);
    const v = Math.max(0.0001, this.envelopeGain.gain.value);
    this.envelopeGain.gain.setValueAtTime(v, t);
    this.envelopeGain.gain.linearRampToValueAtTime(0.0001, t + 0.55);
    void ctx.suspend();
  }

  private buildGraph(ctx: AudioContext): void {
    const bus = ctx.createGain();
    bus.gain.value = 1;

    const envelope = ctx.createGain();
    envelope.gain.value = 0.0001;

    const user = ctx.createGain();
    user.gain.value = 0.0001;

    const footstepMaster = ctx.createGain();
    footstepMaster.gain.value = 0.26;
    footstepMaster.connect(envelope);
    this.footstepMaster = footstepMaster;

    const phoneMaster = ctx.createGain();
    phoneMaster.gain.value = 0.085;
    phoneMaster.connect(envelope);
    this.deskPhoneRings = new DeskPhoneRingManager(ctx, phoneMaster);

    bus.connect(envelope);

    const horrorSink = ctx.createGain();
    horrorSink.gain.value = 0.58;
    horrorSink.connect(envelope);
    this.horrorSink = horrorSink;

    envelope.connect(user);
    user.connect(ctx.destination);

    this.envelopeGain = envelope;
    this.userGain = user;

    const humMix = ctx.createGain();
    humMix.gain.value = 1;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0.046;
    humMix.connect(this.humGain);
    this.humGain.connect(bus);

    const partials: { f: number; w: number }[] = [
      { f: 60, w: 0.55 },
      { f: 120, w: 1 },
      { f: 180, w: 0.4 },
      { f: 240, w: 0.12 },
      { f: 300, w: 0.04 },
    ];

    for (const p of partials) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = p.f;
      o.detune.value = (Math.random() - 0.5) * 7;
      const g = ctx.createGain();
      g.gain.value = p.w * 0.022;
      o.connect(g);
      g.connect(humMix);
      o.start();
      this.oscillators.push(o);
    }

    this.wobbleTarget = this.oscillators[1] ?? null;

    const noiseBuf = createDampedNoiseBuffer(ctx, 5.2);
    const ns = ctx.createBufferSource();
    ns.buffer = noiseBuf;
    ns.loop = true;

    const airLp = ctx.createBiquadFilter();
    airLp.type = "lowpass";
    airLp.frequency.value = 265;
    airLp.Q.value = 0.58;
    const airGain = ctx.createGain();
    airGain.gain.value = 0.048;

    const hissHp = ctx.createBiquadFilter();
    hissHp.type = "highpass";
    hissHp.frequency.value = 3400;
    hissHp.Q.value = 0.5;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.01;

    ns.connect(airLp);
    airLp.connect(airGain);
    airGain.connect(bus);

    ns.connect(hissHp);
    hissHp.connect(hissGain);
    hissGain.connect(bus);

    ns.start();

    const fanBuf = createFanNoiseBuffer(ctx, 3.8);
    const fanSrc = ctx.createBufferSource();
    fanSrc.buffer = fanBuf;
    fanSrc.loop = true;

    const fanBp = ctx.createBiquadFilter();
    fanBp.type = "bandpass";
    fanBp.frequency.value = 215;
    fanBp.Q.value = 0.42;

    const fanLp = ctx.createBiquadFilter();
    fanLp.type = "lowpass";
    fanLp.frequency.value = 1100;
    fanLp.Q.value = 0.55;

    const fanWhine = ctx.createOscillator();
    fanWhine.type = "sine";
    fanWhine.frequency.value = 86;
    const fanWhineGain = ctx.createGain();
    fanWhineGain.gain.value = 0.0025;
    fanWhine.connect(fanWhineGain);
    fanWhine.start();

    fanSrc.connect(fanBp);
    fanBp.connect(fanLp);
    fanWhineGain.connect(fanLp);

    const fanSum = ctx.createGain();
    fanSum.gain.value = 1;
    const fanMaster = ctx.createGain();
    fanMaster.gain.value = 0.022;
    fanSum.connect(fanMaster);
    fanMaster.connect(bus);

    this.fanNoiseOut = fanLp;
    this.fanSum = fanSum;
    fanSrc.start();
  }

  /**
   * Per-frame proximity mix for ceiling fans. `positions` is flat world-space x,y,z.
   * Loud near each fan, silent beyond `outerR` meters.
   */
  updateCeilingFanProximity(
    positions: readonly number[],
    px: number,
    py: number,
    pz: number,
  ): void {
    if (!this.ctx || !this.fanNoiseOut || !this.fanSum) return;
    if (this.ctx.state !== "running") return;

    const ctx = this.ctx;
    const n = Math.floor(positions.length / 3);
    this.ensureFanGainCount(n, ctx);

    const innerR = 2.1;
    const outerR = 14.5;
    const tNow = ctx.currentTime;

    for (let i = 0; i < n; i++) {
      const fx = positions[i * 3]!;
      const fy = positions[i * 3 + 1]!;
      const fz = positions[i * 3 + 2]!;
      const dx = fx - px;
      const dy = fy - py;
      const dz = fz - pz;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      let g = 0;
      if (dist < outerR) {
        if (dist <= innerR) {
          g = 1;
        } else {
          const t = (outerR - dist) / (outerR - innerR);
          const s = t * t * (3 - 2 * t);
          g = s * s;
        }
        const air = 1 / (1 + dist * dist * 0.028);
        g *= Math.min(1, air * 1.15);
      }
      const gn = this.fanPerLocationGains[i]!;
      gn.gain.cancelScheduledValues(tNow);
      gn.gain.setValueAtTime(g, tNow);
    }

    for (let j = n; j < this.fanPerLocationGains.length; j++) {
      const gn = this.fanPerLocationGains[j]!;
      gn.gain.cancelScheduledValues(tNow);
      gn.gain.setValueAtTime(0, tNow);
    }
  }

  private ensureFanGainCount(n: number, ctx: AudioContext): void {
    if (!this.fanNoiseOut || !this.fanSum) return;
    while (this.fanPerLocationGains.length < n) {
      const g = ctx.createGain();
      g.gain.value = 0;
      this.fanNoiseOut.connect(g);
      g.connect(this.fanSum);
      this.fanPerLocationGains.push(g);
    }
  }

  private beginModulation(ctx: AudioContext): void {
    for (const id of this.intervals) {
      window.clearInterval(id);
    }
    this.intervals.length = 0;

    const flicker = window.setInterval(() => {
      if (!this.humGain) return;
      const t = ctx.currentTime;
      const base = 0.046;
      const dip = base * (0.66 + Math.random() * 0.32);
      this.humGain.gain.setTargetAtTime(dip, t, 0.18);
    }, 2200 + Math.random() * 3200);
    this.intervals.push(flicker);

    const wobble = window.setInterval(() => {
      const o = this.wobbleTarget;
      if (!o) return;
      const t = ctx.currentTime;
      o.detune.linearRampToValueAtTime((Math.random() - 0.5) * 16, t + 2.4);
    }, 4500 + Math.random() * 2500);
    this.intervals.push(wobble);
  }
}
