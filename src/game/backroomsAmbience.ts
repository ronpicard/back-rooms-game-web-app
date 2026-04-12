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

declare global {
  interface Window {
    /** Eager `AudioContext` from first `touchstart` before game bootstrap finishes (iOS). */
    __brEarlyAudioCtx?: AudioContext;
  }
}
import {
  MonitorStaticNoiseManager,
  type DeskStaticMonitorRecord,
} from "./deskMonitorStatic";

function audioBasePath(): string {
  const b = import.meta.env.BASE_URL;
  return b.endsWith("/") ? b : `${b}/`;
}

async function fetchDecodeAudio(ctx: AudioContext, url: string): Promise<AudioBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const arr = await res.arrayBuffer();
  return await ctx.decodeAudioData(arr.slice(0));
}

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

/** Default slider position (0–1); slightly above mid for laptop listening. */
export const DEFAULT_VOLUME_01 = 0.54;

/**
 * Linear gain = `volume01 * OUTPUT_GAIN_CAP` before `AudioContext.destination`.
 * At slider 100% this is unity; leave a touch of in-game headroom via the slider, not extra cap.
 */
const OUTPUT_GAIN_CAP = 1;

/**
 * Sub-master gains into the ambience envelope (before user volume).
 * Footsteps / phones / static / office bed are loud vs the chase drone (tuned in `level1Audio`).
 */
const BUS_FOOTSTEP_SFX = 0.49;
const BUS_DESK_PHONE = 0.34;
const BUS_MONITOR_STATIC = 0.29;
const BUS_LEVEL1_HORROR = 0.68;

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
  private monitorStaticNoise: MonitorStaticNoiseManager | null = null;

  private fanNoiseOut: AudioNode | null = null;
  private fanPerLocationGains: GainNode[] = [];
  private fanSum: GainNode | null = null;
  /** Bed sources are started only after `AudioContext` is `running` (iOS/WebKit quirk). */
  private airNoiseSource: AudioBufferSourceNode | null = null;
  private fanLoopSource: AudioBufferSourceNode | null = null;
  private fanWhineOsc: OscillatorNode | null = null;
  private bedSourcesPrimed = false;
  /** Playing `<audio>` bridged into this context once (WebKit unlock pattern). */
  private iosUnlockMedia: HTMLMediaElement | null = null;

  /** Extra buses (Level 1 horror) mixed before the master envelope. */
  private horrorSink: GainNode | null = null;

  /** Glass break sample when fluorescents die (`public/audio/glass_break_oga.wav`). */
  private glassBreakBuffer: AudioBuffer | null = null;
  private glassBreakLoadStarted = false;

  /** Exit door “locked handle” try (`public/audio/mixkit_shut_and_lock_2849.mp3`). */
  private doorLockedBuffer: AudioBuffer | null = null;
  private doorLockedLoadStarted = false;

  /** After first successful ramp-up, later taps only resume (avoid resetting modulation timers). */
  private ambienceEnvelopeKicked = false;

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
    /* setTargetAtTime is unreliable on some iOS builds when waking from suspended. */
    this.userGain.gain.setValueAtTime(linear, t);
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

  /**
   * Call before `start()` on first user gesture: a playing silent `<audio>` piped through
   * `createMediaElementSource` helps Safari / iOS Chrome unlock Web Audio output.
   */
  setIosUnlockMedia(el: HTMLMediaElement | null): void {
    if (el) this.iosUnlockMedia = el;
  }

  start(): void {
    const Ctor = getAudioContextCtor();
    if (!this.ctx && window.__brEarlyAudioCtx) {
      this.ctx = window.__brEarlyAudioCtx;
      delete window.__brEarlyAudioCtx;
    }
    if (!this.ctx) {
      this.ctx = new Ctor();
    }
    const ctx = this.ctx;

    if (!this.graphBuilt) {
      this.buildGraph(ctx);
      this.graphBuilt = true;
    }

    this.bridgeIosUnlockMediaIfNeeded(ctx);

    /* Must run in the same synchronous user-gesture chain as the tap (iOS Safari). */
    this.resumeFromUserGesture(ctx);
    void this.resumeAndKick(ctx);
  }

  private bridgeIosUnlockMediaIfNeeded(ctx: AudioContext): void {
    const el = this.iosUnlockMedia;
    if (!el) return;
    this.iosUnlockMedia = null;
    try {
      const mes = ctx.createMediaElementSource(el);
      const g = ctx.createGain();
      /* Non-zero: some devices power-gain a literal 0 chain differently than Web Audio. */
      g.gain.value = 0.0001;
      mes.connect(g);
      g.connect(ctx.destination);
    } catch {
      /* Already bridged or unsupported */
    }
  }

  /**
   * Mobile Safari keeps `AudioContext` suspended until `resume()` runs during a user gesture.
   * Call from every tap (D-pad, canvas, resume) so audio unlocks and stays unlocked.
   */
  ensureContextRunning(): void {
    if (!this.ctx) {
      this.start();
      return;
    }
    const ctx = this.ctx;
    this.resumeFromUserGesture(ctx);
    void ctx.resume().then(() => {
      if (ctx !== this.ctx) return;
      if (ctx.state === "running") this.applyUserOutput();
    });
  }

  /**
   * Synchronous unlock: `resume()` plus silent one-shots to `destination` and the main mix bus
   * (iOS / Chrome mobile often need routing through the graph that actually carries ambience).
   */
  private resumeFromUserGesture(ctx: AudioContext): void {
    try {
      void ctx.resume();
    } catch {
      /* ignore */
    }

    if (ctx.state === "running") {
      this.applyUserOutput();
      return;
    }

    const prime = (destination: AudioNode): void => {
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(destination);
      const t = ctx.currentTime;
      src.start(t);
      src.stop(t + 1 / Math.max(1, ctx.sampleRate));
    };

    try {
      prime(ctx.destination);
    } catch {
      /* ignore */
    }
    try {
      if (this.userGain && this.graphBuilt) {
        prime(this.userGain);
      }
    } catch {
      /* ignore */
    }
  }

  private kickEnvelopeAndModulation(ctx: AudioContext): void {
    if (ctx !== this.ctx || !this.envelopeGain) return;

    const t = ctx.currentTime;
    this.envelopeGain.gain.cancelScheduledValues(t);
    const ev = Math.max(0.0001, this.envelopeGain.gain.value);
    this.envelopeGain.gain.setValueAtTime(ev, t);
    this.envelopeGain.gain.linearRampToValueAtTime(1, t + 0.45);
    this.applyUserOutput();

    this.beginModulation(ctx);
    this.kickoffGlassBreakLoad(ctx);
    this.kickoffDoorLockedLoad(ctx);
  }

  /** Oscillators / looped buffers must not `.start()` while the context is still suspended on iOS. */
  private primeRunningBedSources(ctx: AudioContext): void {
    if (this.bedSourcesPrimed || ctx !== this.ctx) return;
    if (ctx.state !== "running") return;
    this.bedSourcesPrimed = true;
    for (const o of this.oscillators) {
      try {
        o.start();
      } catch {
        /* already started */
      }
    }
    try {
      this.airNoiseSource?.start();
    } catch {
      /* ignore */
    }
    try {
      this.fanWhineOsc?.start();
    } catch {
      /* ignore */
    }
    try {
      this.fanLoopSource?.start();
    } catch {
      /* ignore */
    }
  }

  private async resumeAndKick(ctx: AudioContext): Promise<void> {
    for (let attempt = 0; attempt < 14 && ctx === this.ctx; attempt++) {
      try {
        await ctx.resume();
      } catch {
        /* ignore */
      }
      if (ctx.state === "running") break;
      await new Promise<void>((r) => requestAnimationFrame(() => r()));
    }

    if (ctx !== this.ctx) return;
    if (ctx.state !== "running") return;

    this.primeRunningBedSources(ctx);

    if (!this.ambienceEnvelopeKicked) {
      this.ambienceEnvelopeKicked = true;
      this.kickEnvelopeAndModulation(ctx);
    } else {
      this.applyUserOutput();
    }
  }

  private kickoffGlassBreakLoad(ctx: AudioContext): void {
    if (this.glassBreakLoadStarted) return;
    this.glassBreakLoadStarted = true;
    void fetchDecodeAudio(ctx, `${audioBasePath()}audio/glass_break_oga.wav`)
      .then((buf) => {
        this.glassBreakBuffer = buf;
      })
      .catch(() => {
        /* procedural fallback in playLightBulbExplosion */
      });
  }

  private kickoffDoorLockedLoad(ctx: AudioContext): void {
    if (this.doorLockedLoadStarted) return;
    this.doorLockedLoadStarted = true;
    void fetchDecodeAudio(ctx, `${audioBasePath()}audio/mixkit_shut_and_lock_2849.mp3`)
      .then((buf) => {
        this.doorLockedBuffer = buf;
      })
      .catch(() => {
        /* no-op if missing */
      });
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
    const peak = sprint ? 0.48 : 0.4;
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

    ring(1318, 0, 0.24, 0.32);
    ring(1760, 0.055, 0.2, 0.28);
    ring(2093, 0.11, 0.13, 0.22);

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
    cg.gain.linearRampToValueAtTime(0.13, t0 + 0.004);
    cg.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
    click.connect(bp);
    bp.connect(cg);
    cg.connect(this.footstepMaster);
    click.start(t0);
    click.stop(t0 + 0.06);
  }

  /**
   * Sharp burst + electrical sag when fluorescents die (same bus as footsteps / key stinger).
   */
  playLightBulbExplosion(): void {
    if (!this.ctx || !this.footstepMaster) return;
    const ctx = this.ctx;
    if (ctx.state !== "running") return;

    const t0 = ctx.currentTime;
    const glass = this.glassBreakBuffer;
    if (glass) {
      const src = ctx.createBufferSource();
      src.buffer = glass;
      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 70;
      hp.Q.value = 0.5;
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 11000;
      lp.Q.value = 0.45;
      const gGlass = ctx.createGain();
      const peak = 0.46;
      const dur = Math.min(glass.duration + 0.08, 2.2);
      gGlass.gain.setValueAtTime(0.0001, t0);
      gGlass.gain.exponentialRampToValueAtTime(peak, t0 + 0.018);
      gGlass.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(hp);
      hp.connect(lp);
      lp.connect(gGlass);
      gGlass.connect(this.footstepMaster);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    }

    const n = Math.max(1, Math.ceil(ctx.sampleRate * 0.2));
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let leak = 0;
    for (let i = 0; i < n; i++) {
      const w = (Math.random() * 2 - 1) * (1 - i / n);
      leak = leak * 0.78 + w * 0.22;
      const crack = (Math.random() > 0.93 ? 1 : 0) * (Math.random() * 2 - 1) * 0.75;
      d[i] = Math.max(-1, Math.min(1, leak * 0.9 + crack));
    }
    const burst = ctx.createBufferSource();
    burst.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 240;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 2600;
    bp.Q.value = 0.55;
    const gBurst = ctx.createGain();
    const burstPeak = glass ? 0.19 : 0.52;
    gBurst.gain.setValueAtTime(0.0001, t0);
    gBurst.gain.exponentialRampToValueAtTime(burstPeak, t0 + 0.0015);
    gBurst.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
    burst.connect(hp);
    hp.connect(bp);
    bp.connect(gBurst);
    gBurst.connect(this.footstepMaster);
    burst.start(t0);
    burst.stop(t0 + 0.21);

    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.setValueAtTime(480, t0);
    o.frequency.exponentialRampToValueAtTime(38, t0 + 0.095);
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 3200;
    f.Q.value = 0.55;
    const gTone = ctx.createGain();
    const tonePeak = glass ? 0.07 : 0.15;
    gTone.gain.setValueAtTime(0.0001, t0);
    gTone.gain.exponentialRampToValueAtTime(tonePeak, t0 + 0.005);
    gTone.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.12);
    o.connect(f);
    f.connect(gTone);
    gTone.connect(this.footstepMaster);
    o.start(t0);
    o.stop(t0 + 0.125);
  }

  /** One-shot when the player tries the locked exit handle; no-op until buffer is loaded. */
  playDoorHandleLocked(): void {
    if (!this.ctx || !this.footstepMaster) return;
    const ctx = this.ctx;
    if (ctx.state !== "running") return;
    const buf = this.doorLockedBuffer;
    if (!buf) return;

    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 80;
    const g = ctx.createGain();
    const dur = Math.min(buf.duration + 0.04, 1.35);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.footstepMaster);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  /** Positional desk-phone rings; no-op until `start()` and context running. */
  updateDeskPhones(
    phones: readonly DeskPhoneRecord[],
    camera: THREE.Camera,
  ): void {
    this.deskPhoneRings?.update(phones, camera);
  }

  updateDeskStaticMonitors(
    monitors: readonly DeskStaticMonitorRecord[],
    camera: THREE.Camera,
  ): void {
    this.monitorStaticNoise?.update(monitors, camera);
  }

  /** Fade out and suspend (optional; pointer unlock no longer calls this by default). */
  stop(): void {
    for (const id of this.intervals) {
      window.clearInterval(id);
    }
    this.intervals.length = 0;

    this.deskPhoneRings?.dispose();
    this.monitorStaticNoise?.dispose();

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
    footstepMaster.gain.value = BUS_FOOTSTEP_SFX;
    footstepMaster.connect(envelope);
    this.footstepMaster = footstepMaster;

    const phoneMaster = ctx.createGain();
    phoneMaster.gain.value = BUS_DESK_PHONE;
    phoneMaster.connect(envelope);
    this.deskPhoneRings = new DeskPhoneRingManager(ctx, phoneMaster);

    const monitorStaticMaster = ctx.createGain();
    monitorStaticMaster.gain.value = BUS_MONITOR_STATIC;
    monitorStaticMaster.connect(envelope);
    this.monitorStaticNoise = new MonitorStaticNoiseManager(ctx, monitorStaticMaster);

    bus.connect(envelope);

    const horrorSink = ctx.createGain();
    horrorSink.gain.value = BUS_LEVEL1_HORROR;
    horrorSink.connect(envelope);
    this.horrorSink = horrorSink;

    envelope.connect(user);
    user.connect(ctx.destination);

    this.envelopeGain = envelope;
    this.userGain = user;

    const humMix = ctx.createGain();
    humMix.gain.value = 1;
    this.humGain = ctx.createGain();
    this.humGain.gain.value = 0.083;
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
      g.gain.value = p.w * 0.032;
      o.connect(g);
      g.connect(humMix);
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
    airGain.gain.value = 0.086;

    const hissHp = ctx.createBiquadFilter();
    hissHp.type = "highpass";
    hissHp.frequency.value = 3400;
    hissHp.Q.value = 0.5;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0.022;

    ns.connect(airLp);
    airLp.connect(airGain);
    airGain.connect(bus);

    ns.connect(hissHp);
    hissHp.connect(hissGain);
    hissGain.connect(bus);

    this.airNoiseSource = ns;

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
    this.fanWhineOsc = fanWhine;

    fanSrc.connect(fanBp);
    fanBp.connect(fanLp);
    fanWhineGain.connect(fanLp);

    const fanSum = ctx.createGain();
    fanSum.gain.value = 1;
    const fanMaster = ctx.createGain();
    fanMaster.gain.value = 0.079;
    fanSum.connect(fanMaster);
    fanMaster.connect(bus);

    this.fanNoiseOut = fanLp;
    this.fanSum = fanSum;
    this.fanLoopSource = fanSrc;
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
        g *= Math.min(1, air * 1.55);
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
      const base = 0.083;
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
