/**
 * Level 1 horror: samples from `public/audio/` (see CREDITS.txt) + Web Audio processing.
 */

import { CHUNK_SIZE } from "./chunkBuilder";

function makeNoiseBurst(
  ctx: AudioContext,
  durSec: number,
  filterFreq: number,
): { src: AudioBufferSourceNode; out: GainNode } {
  const n = Math.max(1, Math.ceil(ctx.sampleRate * durSec));
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let leak = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    leak = leak * 0.92 + w * 0.08;
    d[i] = Math.max(-1, Math.min(1, leak * 2.2));
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const bp = ctx.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = filterFreq;
  bp.Q.value = 0.65;
  const g = ctx.createGain();
  g.gain.value = 1;
  src.connect(bp);
  bp.connect(g);
  return { src, out: g };
}

function audioBasePath(): string {
  const b = import.meta.env.BASE_URL;
  return b.endsWith("/") ? b : `${b}/`;
}

async function fetchDecode(ctx: AudioContext, url: string): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const arr = await res.arrayBuffer();
  return await ctx.decodeAudioData(arr.slice(0));
}

function makeDistortionCurve(amount: number): Float32Array {
  const n = 256;
  const curve = new Float32Array(n);
  const k = amount * 20;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = ((3 + k) * x * 20) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

/**
 * Chase drone (`ambient_horror` / osc fallback) — kept low so office + stingers read over it.
 * Roars, grunts, and aggro hits use separate envelopes into the same horror master.
 */
/** Chase bus gain (multiplied by loop layer gain). */
const CHASE_BUS_PEAK = 0.2;
/** Loop layer when sample is playing vs oscillator fallback. */
const CHASE_LOOP_GAIN_BUFFER = 0.24;
const CHASE_LOOP_GAIN_FALLBACK = 0.12;
/** Idle grunts: audible to ~2 rooms; very close is silent (other layers). */
const GRUNT_DIST_MIN = 3.6;
const GRUNT_DIST_MAX = CHUNK_SIZE * 2.08;

/** At dist (m): 1 = full CHASE_BUS_PEAK, down to ~0.12 when on top of the creature. */
function chaseProximityGainMul(distToPlayer: number): number {
  if (distToPlayer >= 22) return 1;
  if (distToPlayer <= 2.5) return 0.12;
  const t = (distToPlayer - 2.5) / (22 - 2.5);
  return 0.12 + t * t * 0.88;
}

export class Level1HorrorAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private gruntGain: GainNode | null = null;
  private chaseGain: GainNode | null = null;
  private chaseLoopGain: GainNode | null = null;
  private chaseSrc: AudioBufferSourceNode | null = null;
  private chaseStarted = false;
  private chaseWanted = false;
  private roarBuffer: AudioBuffer | null = null;
  private chaseAmbienceBuffer: AudioBuffer | null = null;
  /** Optional heavy footstep; if missing, footsteps are synthesized. */
  private stompBuffer: AudioBuffer | null = null;
  private loadPromise: Promise<void> | null = null;
  private gruntTimer = 0;
  private built = false;

  attach(ctx: AudioContext, destination: AudioNode): void {
    if (this.built) return;
    this.ctx = ctx;
    const m = ctx.createGain();
    m.gain.value = 0.64;
    m.connect(destination);

    const grunt = ctx.createGain();
    grunt.gain.value = 0;
    grunt.connect(m);

    const chase = ctx.createGain();
    chase.gain.value = 0;
    chase.connect(m);

    const chaseLoop = ctx.createGain();
    chaseLoop.gain.value = 0;
    chaseLoop.connect(chase);

    this.master = m;
    this.gruntGain = grunt;
    this.chaseGain = chase;
    this.chaseLoopGain = chaseLoop;

    this.built = true;
  }

  /** Load CC0 / credited samples from `public/audio/`. */
  ensureBuffersLoaded(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return Promise.resolve();
    if (this.roarBuffer && this.chaseAmbienceBuffer) return Promise.resolve();
    if (this.loadPromise) return this.loadPromise;

    const base = audioBasePath();
    this.loadPromise = (async () => {
      try {
        const [roar, amb] = await Promise.all([
          fetchDecode(ctx, `${base}audio/monster_roar.wav`),
          fetchDecode(ctx, `${base}audio/ambient_horror.wav`),
        ]);
        this.roarBuffer = roar;
        this.chaseAmbienceBuffer = amb;
        try {
          this.stompBuffer = await fetchDecode(ctx, `${base}audio/monster_stomp.wav`);
        } catch {
          this.stompBuffer = null;
        }
        for (const o of this.chaseOscs) {
          try {
            o.stop();
            o.disconnect();
          } catch {
            /* ignore */
          }
        }
        this.chaseOscs.length = 0;
        this.chaseOscFallbackBuilt = false;
        this.tryStartChaseLoop();
      } catch (e) {
        console.warn("Level1 horror samples failed to load; using fallbacks.", e);
      }
    })();
    return this.loadPromise;
  }

  private tryStartChaseLoop(): void {
    const ctx = this.ctx;
    const loopG = this.chaseLoopGain;
    if (!this.chaseWanted || !ctx || !loopG) return;
    if (!this.chaseAmbienceBuffer || this.chaseStarted) return;

    this.chaseStarted = true;
    const buf = this.chaseAmbienceBuffer;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = 0.97;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 90;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 3200;
    lp.Q.value = 0.35;
    const sh = ctx.createWaveShaper();
    sh.curve = makeDistortionCurve(1.65);
    sh.oversample = "2x";
    const trem = ctx.createGain();
    trem.gain.value = 1;
    src.connect(hp);
    hp.connect(sh);
    sh.connect(lp);
    lp.connect(trem);
    trem.connect(loopG);
    src.start(t);
    this.chaseSrc = src;
    const pulse = ctx.createOscillator();
    pulse.type = "sine";
    pulse.frequency.value = 3.2;
    const pg = ctx.createGain();
    pg.gain.value = 0.034;
    pulse.connect(pg);
    pg.connect(trem.gain);
    pulse.start(t);
    this.chasePulseCleanup = () => {
      try {
        pulse.stop();
        pulse.disconnect();
        pg.disconnect();
      } catch {
        /* ignore */
      }
    };
    const g = this.chaseGain;
    if (g) {
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(CHASE_BUS_PEAK, t, 0.05);
      loopG.gain.cancelScheduledValues(t);
      loopG.gain.setTargetAtTime(CHASE_LOOP_GAIN_BUFFER, t, 0.08);
    }
  }

  /**
   * Wall-clock duration to match `playFirstRoomExit` playback (for synced visuals).
   */
  firstRoomExitFlickerDurationSec(): number {
    const buf = this.roarBuffer;
    if (buf) return Math.min(buf.duration + 0.05, 4.2);
    return 3.2;
  }

  /**
   * Leaving room 0: full deep monster roar (sample), loud.
   */
  playFirstRoomExit(): void {
    const ctx = this.ctx;
    const dest = this.master;
    if (!ctx || !dest) return;
    const buf = this.roarBuffer;
    const t0 = ctx.currentTime;
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 1;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 42;
      hp.Q.value = 0.5;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 8800;
      lp.Q.value = 0.4;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(0.74, t0 + 0.08);
      env.gain.setValueAtTime(0.64, t0 + Math.min(2.2, buf.duration * 0.55));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(3.4, buf.duration + 0.15));
      src.connect(hp);
      hp.connect(lp);
      lp.connect(env);
      env.connect(dest);
      src.start(t0);
      src.stop(t0 + Math.min(buf.duration + 0.05, 4.2));
      return;
    }
    this.playFallbackRoar(t0, dest, 3.1, 0.74);
  }

  /** Quiet, muffled roar — implies something far off in the halls. */
  playDistantMonsterRumble(): void {
    const ctx = this.ctx;
    const dest = this.master;
    if (!ctx || !dest) return;
    const buf = this.roarBuffer;
    const t0 = ctx.currentTime;
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.66 + Math.random() * 0.08;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 160;
      hp.Q.value = 0.45;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 480;
      lp.Q.value = 0.55;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(0.19, t0 + 0.2);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.55);
      src.connect(hp);
      hp.connect(lp);
      lp.connect(env);
      env.connect(dest);
      const startOff = buf.duration * (0.06 + Math.random() * 0.12);
      const slice = Math.min(buf.duration * 0.5, 2.6);
      src.start(t0, startOff, slice);
      return;
    }
    this.playFallbackRoar(t0, dest, 1.75, 0.1);
  }

  playAggroYell(): void {
    const ctx = this.ctx;
    const dest = this.master;
    if (!ctx || !dest) return;
    const buf = this.roarBuffer;
    const t0 = ctx.currentTime;
    if (buf) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 1.12;
      const sh = ctx.createWaveShaper();
      sh.curve = makeDistortionCurve(2.8);
      sh.oversample = "2x";
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 520;
      bp.Q.value = 0.55;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(0.6, t0 + 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(1.35, buf.duration * 0.42));
      src.connect(sh);
      sh.connect(bp);
      bp.connect(env);
      env.connect(dest);
      const dur = Math.min(buf.duration * 0.5, 2.2);
      src.start(t0, 0.04, dur);
      return;
    }
    const { src, out } = makeNoiseBurst(ctx, 0.62, 340);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(0.56, t0 + 0.04);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.58);
    out.connect(env);
    env.connect(dest);
    src.start(t0);
    src.stop(t0 + 0.62);
  }

  private playFallbackRoar(t0: number, dest: AudioNode, dur: number, peak: number): void {
    const ctx = this.ctx!;
    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(44, t0);
    sub.frequency.exponentialRampToValueAtTime(26, t0 + dur * 0.4);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t0);
    sg.gain.exponentialRampToValueAtTime(peak * 0.62, t0 + 0.5);
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    sub.connect(sg);
    sg.connect(dest);
    sub.start(t0);
    sub.stop(t0 + dur + 0.06);
    const { src, out } = makeNoiseBurst(ctx, dur, 380);
    const screamBp = ctx.createBiquadFilter();
    screamBp.type = "bandpass";
    screamBp.Q.value = 3.4;
    screamBp.frequency.setValueAtTime(380, t0);
    screamBp.frequency.exponentialRampToValueAtTime(3200, t0 + dur * 0.28);
    out.disconnect();
    out.connect(screamBp);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(peak * 0.78, t0 + dur * 0.17);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    screamBp.connect(env);
    env.connect(dest);
    src.start(t0);
    src.stop(t0 + dur + 0.03);
  }

  /**
   * While chase audio is active, pull master chase bus down when the player is very close
   * (loud layers stack uncomfortably in tight corridors).
   */
  tickMonsterEncounterMix(distToPlayer: number, chaseActive: boolean): void {
    const ctx = this.ctx;
    const g = this.chaseGain;
    if (!ctx || !g || !chaseActive) return;
    const t = ctx.currentTime;
    const trim = CHASE_BUS_PEAK * chaseProximityGainMul(distToPlayer);
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(trim, t, 0.12);
  }

  /** Heavy footstep / impact while the creature moves (buffer or synthesized). */
  playMonsterFootstep(sprinting: boolean): void {
    const ctx = this.ctx;
    const dest = this.master;
    if (!ctx || !dest) return;
    const t0 = ctx.currentTime;
    const buf = this.stompBuffer;
    if (buf && buf.duration > 0.04) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = sprinting ? 1.08 : 0.86;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 55;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 2400;
      const sh = ctx.createWaveShaper();
      sh.curve = makeDistortionCurve(2.2);
      sh.oversample = "2x";
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(sprinting ? 0.3 : 0.22, t0 + 0.025);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(0.28, buf.duration * 0.95));
      src.connect(hp);
      hp.connect(sh);
      sh.connect(lp);
      lp.connect(env);
      env.connect(dest);
      src.start(t0);
      src.stop(t0 + Math.min(buf.duration + 0.02, 0.45));
      return;
    }
    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(118, t0);
    sub.frequency.exponentialRampToValueAtTime(36, t0 + 0.12);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t0);
    sg.gain.exponentialRampToValueAtTime(sprinting ? 0.28 : 0.18, t0 + 0.016);
    sg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
    sub.connect(sg);
    const { src, out } = makeNoiseBurst(ctx, 0.072, 72 + Math.random() * 55);
    const lpN = ctx.createBiquadFilter();
    lpN.type = "lowpass";
    lpN.frequency.value = sprinting ? 520 : 380;
    out.disconnect();
    out.connect(lpN);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t0);
    ng.gain.exponentialRampToValueAtTime(0.21, t0 + 0.01);
    ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.09);
    lpN.connect(ng);
    const mix = ctx.createGain();
    mix.gain.value = 1;
    sg.connect(mix);
    ng.connect(mix);
    const res = ctx.createBiquadFilter();
    res.type = "peaking";
    res.frequency.value = 220;
    res.Q.value = 0.55;
    res.gain.value = sprinting ? 5 : 7;
    mix.connect(res);
    res.connect(dest);
    sub.start(t0);
    sub.stop(t0 + 0.22);
    src.start(t0);
    src.stop(t0 + 0.09);
  }

  setChaseMusic(on: boolean): void {
    const g = this.chaseGain;
    const loopG = this.chaseLoopGain;
    const ctx = this.ctx;
    if (!g || !loopG || !ctx) return;
    const t = ctx.currentTime;
    this.chaseWanted = on;

    if (on) {
      this.tryStartChaseLoop();
      if (!this.chaseStarted && !this.chaseAmbienceBuffer && !this.chaseOscFallbackBuilt) {
        this.buildChaseOscFallback(ctx, loopG);
      }
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(CHASE_BUS_PEAK, t, 0.05);
      loopG.gain.cancelScheduledValues(t);
      loopG.gain.setTargetAtTime(
        this.chaseAmbienceBuffer && this.chaseStarted
          ? CHASE_LOOP_GAIN_BUFFER
          : CHASE_LOOP_GAIN_FALLBACK,
        t,
        0.08,
      );
    } else {
      g.gain.cancelScheduledValues(t);
      g.gain.setTargetAtTime(0.0001, t, 0.14);
      loopG.gain.cancelScheduledValues(t);
      loopG.gain.setTargetAtTime(0.0001, t, 0.12);
      this.stopChaseSource();
    }
  }

  private chaseOscFallbackBuilt = false;
  private chaseOscs: OscillatorNode[] = [];
  private chasePulseCleanup: (() => void) | null = null;

  private buildChaseOscFallback(ctx: AudioContext, loopG: GainNode): void {
    if (this.chaseOscFallbackBuilt) return;
    this.chaseOscFallbackBuilt = true;
    const freqs = [48, 73, 111, 166];
    for (const f of freqs) {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      const gn = ctx.createGain();
      gn.gain.value = f < 60 ? 0.026 : 0.014;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 380;
      o.connect(lp);
      lp.connect(gn);
      gn.connect(loopG);
      o.start();
      this.chaseOscs.push(o);
    }
  }

  private stopChaseSource(): void {
    this.chasePulseCleanup?.();
    this.chasePulseCleanup = null;
    if (this.chaseSrc) {
      try {
        this.chaseSrc.stop();
        this.chaseSrc.disconnect();
      } catch {
        /* ignore */
      }
      this.chaseSrc = null;
    }
    this.chaseStarted = false;
  }

  updateGrunts(dt: number, distToPlayer: number): void {
    const g = this.gruntGain;
    const ctx = this.ctx;
    if (!g || !ctx) return;
    if (distToPlayer > GRUNT_DIST_MAX || distToPlayer < GRUNT_DIST_MIN) {
      const t = ctx.currentTime;
      g.gain.setTargetAtTime(0.0001, t, 0.1);
      return;
    }
    const prox =
      1 - (distToPlayer - GRUNT_DIST_MIN) / (GRUNT_DIST_MAX - GRUNT_DIST_MIN);
    const t = ctx.currentTime;
    g.gain.setTargetAtTime(0.048 + prox * 0.195, t, 0.08);

    this.gruntTimer -= dt;
    if (this.gruntTimer > 0) return;
    this.gruntTimer = 0.22 + Math.random() * 0.42;

    const buf = this.roarBuffer;
    const t0 = ctx.currentTime;
    if (buf && buf.duration > 0.5) {
      const sliceDur = 0.24 + Math.random() * 0.26;
      const maxOff = Math.max(0.1, buf.duration - sliceDur - 0.12);
      const offset = buf.duration * 0.32 + Math.random() * maxOff * 0.62;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.36 + Math.random() * 0.14;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = 120 + prox * 340;
      bp.Q.value = 2.35;
      const sh = ctx.createWaveShaper();
      sh.curve = makeDistortionCurve(2.55 + prox * 1.45);
      sh.oversample = "2x";
      const env = ctx.createGain();
      const peak = (0.38 + prox * 0.52) * 0.72;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(peak, t0 + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + sliceDur + 0.06);
      src.connect(sh);
      sh.connect(bp);
      bp.connect(env);
      env.connect(g);
      src.start(t0, offset, sliceDur);
      return;
    }
    const { src, out } = makeNoiseBurst(ctx, 0.14, 220 + Math.random() * 220);
    const mg = ctx.createGain();
    mg.gain.setValueAtTime(0.0001, t0);
    mg.gain.exponentialRampToValueAtTime((0.35 + prox * 0.45) * 0.72, t0 + 0.012);
    mg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13);
    out.connect(mg);
    mg.connect(g);
    src.start(t0);
    src.stop(t0 + 0.14);
  }

  dispose(): void {
    this.chaseWanted = false;
    this.stopChaseSource();
    for (const o of this.chaseOscs) {
      try {
        o.stop();
        o.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.chaseOscs.length = 0;
    this.chaseOscFallbackBuilt = false;
    this.master?.disconnect();
    this.master = null;
    this.gruntGain = null;
    this.chaseGain = null;
    this.chaseLoopGain = null;
    this.built = false;
    this.roarBuffer = null;
    this.chaseAmbienceBuffer = null;
    this.stompBuffer = null;
    this.loadPromise = null;
  }
}
