import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { createBackroomsMaterials } from "./game/materials";
import { LiminalWarpShader } from "./game/liminalScreenWarp";
import { loadBundledMonitorStaticTexture } from "./game/monitorStaticTexture";
import { CHUNK_SIZE, DOOR_WIDTH, TRIM_H, WALL_HEIGHT, WALL_T } from "./game/chunkBuilder";
import { circleIntersectsSolidsYRange } from "./game/collision";
import { ChunkWorld } from "./game/ChunkWorld";
import { PlayerController } from "./game/PlayerController";
import { BackroomsAmbience, DEFAULT_VOLUME_01 } from "./game/backroomsAmbience";
import {
  createHazmatReflectionGroup,
  updateHazmatReflection,
} from "./game/hazmatReflection";
import { loadWallArtTextures } from "./game/loadWallArt";
import { ThoughtOverlay } from "./game/thoughtOverlay";
import { incrementMirrorRenderGen } from "./game/mirrorReflectorPerf";
import {
  Level1World,
  LEVEL_EXIT_CX,
  LEVEL_EXIT_CZ,
  LEVEL_EXIT_DOOR_HEIGHT,
  LEVEL_EXIT_DOOR_WIDTH,
  LEVEL_LAYOUT_SEED,
  deriveLevel1Params,
  level1ExitDoorCollisionAABBs,
  level1ExitSouthInfillCollisionAABBs,
  level1ExitDoorPivotPosition,
} from "./game/Level1World";
import { objectiveOverlayText } from "./game/objectiveText";
import { capRenderPixelRatio, verticalFovDegForAspect } from "./game/renderTuning";
import { parseUnsignedIntQueryParam } from "./game/urlQuery";
import { Level1HorrorAudio } from "./game/level1Audio";
import {
  Level1Monster,
  MONSTER_HALF_XZ,
  applyDebugKeyDoorXRay,
  applyDebugMonsterXRay,
  loadLevel1MonsterGltfTemplate,
  resolveDebugKeyDoorXRayEnabled,
  resolveDebugMonsterXRayEnabled,
  type Level1MonsterGltfTemplate,
} from "./game/level1Monster";

const canvas = document.querySelector<HTMLCanvasElement>("#c")!;
const hudEscHintEl = document.querySelector<HTMLParagraphElement>("#hud-esc-hint")!;
const settingsDetailHintEl = document.querySelector<HTMLParagraphElement>(
  "#settings-detail-hint",
)!;
const settingsCoordsEl = document.querySelector<HTMLParagraphElement>(
  "#settings-coords",
)!;
const settingsEl = document.querySelector<HTMLDivElement>("#settings")!;
const volSlider = document.querySelector<HTMLInputElement>("#volume-slider")!;
const volValue = document.querySelector<HTMLSpanElement>("#volume-value")!;
const sensSlider =
  document.querySelector<HTMLInputElement>("#sensitivity-slider")!;
const sensValue =
  document.querySelector<HTMLSpanElement>("#sensitivity-value")!;
const muteBtn = document.querySelector<HTMLButtonElement>("#mute-btn")!;
const restartBtn = document.querySelector<HTMLButtonElement>("#restart-btn")!;
const resumeBtn = document.querySelector<HTMLButtonElement>("#resume-btn")!;
const thoughtLineEl =
  document.querySelector<HTMLParagraphElement>("#thought-line")!;
const objectiveLineEl =
  document.querySelector<HTMLParagraphElement>("#objective-line")!;
const objectivesTextEl =
  document.querySelector<HTMLParagraphElement>("#objectives-text")!;
const endWinEl = document.querySelector<HTMLDivElement>("#end-win")!;
const endLoseEl = document.querySelector<HTMLDivElement>("#end-lose")!;
const mobileTouchUiEl = document.querySelector<HTMLDivElement>("#mobile-touch-ui");
const mobileSettingsBtn = document.querySelector<HTMLButtonElement>("#mobile-settings-btn");
const mobileSprintBtn = document.querySelector<HTMLButtonElement>("#mobile-sprint-btn");

const mqCoarseTouch = window.matchMedia("(hover: none) and (pointer: coarse)");
function isMobileTouchUi(): boolean {
  return mqCoarseTouch.matches;
}
function syncMobileTouchHtmlClass(): void {
  const on = mqCoarseTouch.matches;
  document.documentElement.classList.toggle("mobile-coarse-touch", on);
  if (mobileTouchUiEl) mobileTouchUiEl.setAttribute("aria-hidden", on ? "false" : "true");
}
mqCoarseTouch.addEventListener("change", syncMobileTouchHtmlClass);
syncMobileTouchHtmlClass();

/** Touch screen without `pointer: coarse` (some phones/tablets) still need canvas + audio unlock. */
function touchInputForGame(): boolean {
  return (
    isMobileTouchUi() ||
    (typeof navigator !== "undefined" && (navigator.maxTouchPoints ?? 0) > 0)
  );
}

const titleScreenEl = document.querySelector<HTMLDivElement>("#title-screen");
const titleScreenStartBtn = document.querySelector<HTMLButtonElement>("#title-screen-start");
const audioStartOverlayEl = document.querySelector<HTMLDivElement>("#audio-start-overlay");
const audioStartBtnEl = document.querySelector<HTMLButtonElement>("#audio-start-btn");
const postAudioSoundHintEl = document.querySelector<HTMLDivElement>("#post-audio-sound-hint");
const postAudioSoundHintTextEl = document.querySelector<HTMLParagraphElement>(
  ".post-audio-sound-hint__text",
);

/** Centered hint after audio-start overlay; 5s fade (touch / coarse-pointer mobile only). */
function triggerPostAudioSoundHintAfterStartDismiss(): void {
  if (!touchInputForGame() || !postAudioSoundHintEl || !postAudioSoundHintTextEl) return;
  const root = postAudioSoundHintEl;
  const textEl = postAudioSoundHintTextEl;
  root.classList.remove("post-audio-sound-hint--animate", "hidden");
  root.setAttribute("aria-hidden", "false");
  void root.offsetWidth;
  root.classList.add("post-audio-sound-hint--animate");
  textEl.addEventListener(
    "animationend",
    () => {
      root.classList.add("hidden");
      root.classList.remove("post-audio-sound-hint--animate");
      root.setAttribute("aria-hidden", "true");
    },
    { once: true },
  );
}
/** While true, capture-phase touch must not call full unlock (overlay must get a dedicated tap). */
let blockGlobalAudioUnlock = touchInputForGame();
let audioStartOverlayDismissed = false;

/** Title overlay: game renders behind it; Start unlocks touch audio / navigation (see bootstrap). */
let titleScreenDismissed = false;

/** Set in `bootstrap` to run touch audio unlock in the same gesture as Start. */
let titleScreenEngageCallback: (() => void) | null = null;

titleScreenEl?.setAttribute("aria-hidden", "false");

function dismissTitleScreen(): void {
  if (titleScreenDismissed || !titleScreenEl) return;
  titleScreenDismissed = true;
  titleScreenEngageCallback?.();
  titleScreenEl.classList.add("title-screen--exiting");
  window.setTimeout(() => {
    titleScreenEl.classList.add("hidden");
    titleScreenEl.classList.remove("title-screen--exiting");
    titleScreenEl.setAttribute("aria-hidden", "true");
  }, 520);
}

titleScreenStartBtn?.addEventListener(
  "pointerdown",
  (e) => {
    e.preventDefault();
    e.stopPropagation();
    dismissTitleScreen();
  },
  { passive: false },
);
titleScreenStartBtn?.addEventListener("click", (e) => {
  e.preventDefault();
  e.stopPropagation();
  dismissTitleScreen();
});

window.addEventListener(
  "keydown",
  (e: KeyboardEvent) => {
    if (e.code !== "Escape" || e.repeat) return;
    if (!titleScreenEl || titleScreenEl.classList.contains("hidden")) return;
    if (titleScreenDismissed) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    dismissTitleScreen();
  },
  true,
);

function audioStartOverlayVisible(): boolean {
  return Boolean(audioStartOverlayEl && !audioStartOverlayEl.classList.contains("hidden"));
}

/** Set from `bootstrap` once `onEngageGameAudio` exists; first `touchstart` may happen earlier. */
let audioUnlockFromUi: (() => void) | null = null;

/**
 * Create/resume an `AudioContext` on the first touch **before** async bootstrap finishes.
 * Without this, iOS users who tap while textures load never hit a valid unlock chain.
 */
function runEarlyIosAudioTouch(): void {
  if (!("ontouchstart" in window)) return;
  if (window.__brEarlyAudioCtx) {
    void window.__brEarlyAudioCtx.resume().catch(() => {});
    return;
  }
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  const ctx = new Ctor();
  window.__brEarlyAudioCtx = ctx;
  try {
    void ctx.resume();
  } catch {
    /* ignore */
  }
  try {
    const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
    const s = ctx.createBufferSource();
    s.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = 0;
    s.connect(g);
    g.connect(ctx.destination);
    const t = ctx.currentTime;
    s.start(t);
    s.stop(t + 1 / Math.max(1, ctx.sampleRate));
  } catch {
    /* ignore */
  }
}

if (typeof window !== "undefined" && "ontouchstart" in window) {
  window.addEventListener(
    "touchstart",
    () => {
      runEarlyIosAudioTouch();
      if (!blockGlobalAudioUnlock) audioUnlockFromUi?.();
    },
    { capture: true, passive: true },
  );
}

/** Valid empty WAV for `<audio>` unlock (data URIs are flaky on iOS). */
function makeSilentWavObjectUrl(): string {
  const sampleRate = 44100;
  const seconds = 0.4;
  const n = Math.floor(sampleRate * seconds);
  const dataSize = n * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const v = new DataView(buffer);
  let p = 0;
  const wStr = (s: string): void => {
    for (let i = 0; i < s.length; i++) {
      v.setUint8(p++, s.charCodeAt(i));
    }
  };
  wStr("RIFF");
  v.setUint32(p, 36 + dataSize, true);
  p += 4;
  wStr("WAVEfmt ");
  v.setUint32(p, 16, true);
  p += 4;
  v.setUint16(p, 1, true);
  p += 2;
  v.setUint16(p, 1, true);
  p += 2;
  v.setUint32(p, sampleRate, true);
  p += 4;
  v.setUint32(p, sampleRate * 2, true);
  p += 4;
  v.setUint16(p, 2, true);
  p += 2;
  v.setUint16(p, 16, true);
  p += 2;
  wStr("data");
  v.setUint32(p, dataSize, true);
  p += 4;
  return URL.createObjectURL(new Blob([buffer], { type: "audio/wav" }));
}

let html5UnlockUrl: string | null = null;
let html5UnlockEl: HTMLAudioElement | null = null;

function getOrCreateSilentWavUrl(): string {
  if (html5UnlockUrl) return html5UnlockUrl;
  html5UnlockUrl = makeSilentWavObjectUrl();
  return html5UnlockUrl;
}

/** iOS Safari: inline silent `<audio>` + Web Audio `createMediaElementSource` unlocks output. */
function primeHtml5AudioFromGesture(): HTMLAudioElement | null {
  if (html5UnlockEl) return html5UnlockEl;
  try {
    const el = new Audio();
    el.setAttribute("playsinline", "true");
    el.setAttribute("webkit-playsinline", "true");
    el.preload = "auto";
    el.loop = true;
    el.volume = 0.0001;
    el.src = getOrCreateSilentWavUrl();
    el.setAttribute("aria-hidden", "true");
    /* Detached <audio> often fails to unlock on iOS; keep it in the document. */
    el.style.cssText =
      "position:fixed;width:1px;height:1px;left:-9999px;top:0;opacity:0;pointer-events:none";
    document.body?.appendChild(el);
    html5UnlockEl = el;
    void el.play().catch(() => {});
    return el;
  } catch {
    return null;
  }
}

function layoutSeedFromUrl(): number {
  return parseUnsignedIntQueryParam(
    window.location.search,
    "seed",
    LEVEL_LAYOUT_SEED,
  );
}

/** Internal framebuffer scale (1 = match CSS viewport size; DPR applied separately). */
const INTERNAL_RENDER_SCALE = 1;

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  powerPreference: "high-performance",
  stencil: false,
  depth: true,
  logarithmicDepthBuffer: true,
});
renderer.setPixelRatio(capRenderPixelRatio(window.devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
const sceneBackgroundColor = new THREE.Color("#d2c9a8");
scene.background = sceneBackgroundColor;
scene.fog = new THREE.FogExp2(0xddd2b8, 0.036);

const camera = new THREE.PerspectiveCamera(
  verticalFovDegForAspect(window.innerWidth / window.innerHeight),
  window.innerWidth / window.innerHeight,
  0.035,
  85,
);
camera.layers.disable(1);

/* MSAA on the composer target — the renderer's own antialias flag does not apply
 * when rendering into an EffectComposer. */
const composerSize = renderer.getDrawingBufferSize(new THREE.Vector2());
const screenComposer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(composerSize.x, composerSize.y, {
    type: THREE.HalfFloatType,
    samples: 4,
  }),
);
screenComposer.addPass(new RenderPass(scene, camera));
const liminalWarpPass = new ShaderPass(LiminalWarpShader);
screenComposer.addPass(liminalWarpPass);
screenComposer.addPass(new OutputPass());

const mqLiminalReduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
function syncLiminalWarpAmp(): void {
  liminalWarpPass.uniforms.uAmp.value = mqLiminalReduceMotion.matches ? 0 : 1;
}
mqLiminalReduceMotion.addEventListener("change", syncLiminalWarpAmp);
syncLiminalWarpAmp();

const levelHemiLight = new THREE.HemisphereLight(0xfff4e6, 0x3a3020, 0.52);
scene.add(levelHemiLight);
const levelAmbLight = new THREE.AmbientLight(0xfff0dc, 0.38);
scene.add(levelAmbLight);

/** Lerp targets for post–key global blackout (red, underlit look). */
const LEVEL_ATMOSPHERE = {
  bgN: new THREE.Color("#d2c9a8"),
  bgB: new THREE.Color("#0a0202"),
  fogN: new THREE.Color(0xddd2b8),
  fogB: new THREE.Color(0x481212),
  fogDenN: 0.036,
  fogDenB: 0.055,
  hemiSkyN: new THREE.Color(0xfff4e6),
  hemiSkyB: new THREE.Color(0xff6565),
  hemiGndN: new THREE.Color(0x3a3020),
  hemiGndB: new THREE.Color(0x080101),
  hemiIntN: 0.52,
  hemiIntB: 0.33,
  ambN: new THREE.Color(0xfff0dc),
  ambB: new THREE.Color(0xff4a4a),
  ambIntN: 0.38,
  ambIntB: 0.11,
};

let blackoutAtmosphereMix = 0;

function snapLevelAtmosphereNormal(): void {
  blackoutAtmosphereMix = 0;
  sceneBackgroundColor.copy(LEVEL_ATMOSPHERE.bgN);
  const fog = scene.fog as THREE.FogExp2;
  fog.color.copy(LEVEL_ATMOSPHERE.fogN);
  fog.density = LEVEL_ATMOSPHERE.fogDenN;
  levelHemiLight.color.copy(LEVEL_ATMOSPHERE.hemiSkyN);
  levelHemiLight.groundColor.copy(LEVEL_ATMOSPHERE.hemiGndN);
  levelHemiLight.intensity = LEVEL_ATMOSPHERE.hemiIntN;
  levelAmbLight.color.copy(LEVEL_ATMOSPHERE.ambN);
  levelAmbLight.intensity = LEVEL_ATMOSPHERE.ambIntN;
}

function updateLevelBlackoutAtmosphere(dt: number, blackout: boolean): void {
  const target = blackout ? 1 : 0;
  blackoutAtmosphereMix += (target - blackoutAtmosphereMix) * Math.min(1, dt * 2.6);
  const t = blackoutAtmosphereMix;
  sceneBackgroundColor.copy(LEVEL_ATMOSPHERE.bgN).lerp(LEVEL_ATMOSPHERE.bgB, t);
  const fog = scene.fog as THREE.FogExp2;
  fog.color.copy(LEVEL_ATMOSPHERE.fogN).lerp(LEVEL_ATMOSPHERE.fogB, t);
  fog.density = THREE.MathUtils.lerp(LEVEL_ATMOSPHERE.fogDenN, LEVEL_ATMOSPHERE.fogDenB, t);
  levelHemiLight.color.copy(LEVEL_ATMOSPHERE.hemiSkyN).lerp(LEVEL_ATMOSPHERE.hemiSkyB, t);
  levelHemiLight.groundColor
    .copy(LEVEL_ATMOSPHERE.hemiGndN)
    .lerp(LEVEL_ATMOSPHERE.hemiGndB, t);
  levelHemiLight.intensity = THREE.MathUtils.lerp(
    LEVEL_ATMOSPHERE.hemiIntN,
    LEVEL_ATMOSPHERE.hemiIntB,
    t,
  );
  levelAmbLight.color.copy(LEVEL_ATMOSPHERE.ambN).lerp(LEVEL_ATMOSPHERE.ambB, t);
  levelAmbLight.intensity = THREE.MathUtils.lerp(
    LEVEL_ATMOSPHERE.ambIntN,
    LEVEL_ATMOSPHERE.ambIntB,
    t,
  );
}

function makeKeyMesh(): THREE.Object3D {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.14, 0.038, 12, 28),
    new THREE.MeshStandardMaterial({
      color: 0xc9a227,
      metalness: 0.85,
      roughness: 0.28,
      emissive: 0x3a2808,
      emissiveIntensity: 0.35,
    }),
  );
  ring.rotation.x = Math.PI / 2;
  g.add(ring);
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(0.06, 0.22, 0.06),
    new THREE.MeshStandardMaterial({ color: 0x8a7a48, metalness: 0.4, roughness: 0.5 }),
  );
  shaft.position.y = -0.16;
  g.add(shaft);
  return g;
}

/**
 * Spawn the creature on open floor in the exit room (avoids desks / wall segments from procedural props).
 */
function pickMonsterSpawnXZ(chunkSolids: readonly number[]): { x: number; z: number } {
  const S = CHUNK_SIZE;
  const ox = LEVEL_EXIT_CX * S;
  const oz = LEVEL_EXIT_CZ * S;
  const half = MONSTER_HALF_XZ + 0.2;
  const yLo = 0.1;
  const yHi = 2.78;
  const pad = 0.92;
  const zMax = oz + S * 0.62;

  for (let zi = 0; zi <= 10; zi++) {
    for (let xi = 0; xi <= 10; xi++) {
      const tx = ox + pad + (xi / 10) * (S - 2 * pad);
      const tz = oz + pad + (zi / 10) * (zMax - oz - pad);
      if (!circleIntersectsSolidsYRange(tx, tz, half, chunkSolids, yLo, yHi)) {
        return { x: tx, z: tz };
      }
    }
  }

  let bx = ox + S * 0.5;
  let bz = oz + S * 0.36;
  for (let r = 0.3; r < 5; r += 0.28) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const tx = bx + Math.cos(ang) * r;
      const tz = bz + Math.sin(ang) * r;
      if (tx < ox + pad || tx > ox + S - pad || tz < oz + pad || tz > zMax) continue;
      if (!circleIntersectsSolidsYRange(tx, tz, half, chunkSolids, yLo, yHi)) {
        return { x: tx, z: tz };
      }
    }
  }
  return { x: bx, z: bz };
}

function refineMonsterSpawnIfOverlapping(
  x: number,
  z: number,
  chunkSolids: readonly number[],
): { x: number; z: number } {
  const half = MONSTER_HALF_XZ + 0.18;
  const yLo = 0.1;
  const yHi = 2.78;
  if (!circleIntersectsSolidsYRange(x, z, half, chunkSolids, yLo, yHi)) {
    return { x, z };
  }
  for (let s = 0.22; s < 3.2; s += 0.22) {
    for (let a = 0; a < 14; a++) {
      const ang = (a / 14) * Math.PI * 2;
      const tx = x + Math.cos(ang) * s;
      const tz = z + Math.sin(ang) * s;
      if (!circleIntersectsSolidsYRange(tx, tz, half, chunkSolids, yLo, yHi)) {
        return { x: tx, z: tz };
      }
    }
  }
  return { x, z };
}

/**
 * Fills the wide south-wall doorway with the same wallpaper as the room, leaving only the
 * narrow exit door opening — avoids a blank “panel” where chunk geometry has a gap.
 */
function buildExitSouthOpeningInfill(
  wallMat: THREE.MeshStandardMaterial,
  trimMat: THREE.MeshStandardMaterial,
): THREE.Group {
  const S = CHUNK_SIZE;
  const D = DOOR_WIDTH;
  const T = WALL_T;
  const mid = S * 0.5;
  const halfDoor = D * 0.5;
  const wallH = WALL_HEIGHT - TRIM_H;
  const wallPy = TRIM_H + wallH * 0.5;
  const northLenA = Math.max(0.05, mid - halfDoor - T);
  const northLenB = Math.max(0.05, mid - halfDoor - T);

  const dw = LEVEL_EXIT_DOOR_WIDTH;
  const dh = LEVEL_EXIT_DOOR_HEIGHT;

  const gapLeft = northLenA;
  const gapRight = S - northLenB;
  const doorLeft = mid - dw * 0.5;
  const doorRight = mid + dw * 0.5;

  const zCenter = S - T - 0.022;
  const slabD = 0.04;
  /** Matches chunk baseboard depth on north/south walls. */
  const trimZ = S - T * 0.5;

  const g = new THREE.Group();
  const mat = wallMat.clone();

  const wLeft = doorLeft - gapLeft;
  if (wLeft > 0.04) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(wLeft, wallH, slabD), mat);
    m.position.set(gapLeft + wLeft * 0.5, wallPy, zCenter);
    g.add(m);
  }

  const wRight = gapRight - doorRight;
  if (wRight > 0.04) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(wRight, wallH, slabD), mat.clone());
    m.position.set(doorRight + wRight * 0.5, wallPy, zCenter);
    g.add(m);
  }

  const topH = WALL_HEIGHT - dh;
  if (topH > 0.04) {
    const gapW = gapRight - gapLeft;
    const topY = dh + topH * 0.5;
    const m = new THREE.Mesh(new THREE.BoxGeometry(gapW, topH, slabD), mat.clone());
    m.position.set(mid, topY, zCenter);
    g.add(m);
  }

  /* Corridor opening is `D` wide; exit door is `dw`. Fill jamb floor strips so baseboard meets the door. */
  const jambAlongX = (D - dw) * 0.5;
  if (jambAlongX > 0.02) {
    /* Clone trim: exit infill gets `applyDebugKeyDoorXRay`, which toggles depthTest on materials.
     * Using the shared `mats.trim` would disable depth test for every chunk’s baseboards. */
    const trimOnly = trimMat.clone();
    const trimY = TRIM_H * 0.5;
    const jGeo = new THREE.BoxGeometry(jambAlongX, TRIM_H, T);
    const leftCx = mid - (D + dw) * 0.25;
    const rightCx = mid + (D + dw) * 0.25;
    const tL = new THREE.Mesh(jGeo, trimOnly);
    tL.position.set(leftCx, trimY, trimZ);
    g.add(tL);
    const tR = new THREE.Mesh(jGeo, trimOnly);
    tR.position.set(rightCx, trimY, trimZ);
    g.add(tR);
  }

  const signCanvas = document.createElement("canvas");
  signCanvas.width = 512;
  signCanvas.height = 128;
  const sctx = signCanvas.getContext("2d")!;
  sctx.fillStyle = "#0f2a0f";
  sctx.fillRect(0, 0, 512, 128);
  sctx.strokeStyle = "#d8d8d8";
  sctx.lineWidth = 10;
  sctx.strokeRect(14, 14, 484, 100);
  sctx.fillStyle = "#e41a1a";
  sctx.font = "bold 78px system-ui, sans-serif";
  sctx.textAlign = "center";
  sctx.textBaseline = "middle";
  sctx.fillText("EXIT", 256, 64);
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace;
  signTex.needsUpdate = true;
  const signW = 0.55;
  const signH = 0.12;
  const exitSign = new THREE.Mesh(
    new THREE.PlaneGeometry(signW, signH),
    new THREE.MeshBasicMaterial({ map: signTex }),
  );
  exitSign.position.set(mid, dh + 0.22, zCenter - 0.03);
  exitSign.rotation.y = Math.PI;
  g.add(exitSign);

  g.position.set(LEVEL_EXIT_CX * S, 0, LEVEL_EXIT_CZ * S);
  return g;
}

/** Hinged door leaf only (wallpaper infill handles the surround). */
function buildExitDoorVisuals(): THREE.Group {
  const pivot = new THREE.Group();

  const wood = new THREE.MeshStandardMaterial({
    color: 0x3d2e1c,
    metalness: 0.18,
    roughness: 0.72,
  });
  const woodDeep = new THREE.MeshStandardMaterial({
    color: 0x2a1f12,
    metalness: 0.12,
    roughness: 0.78,
  });
  const metal = new THREE.MeshStandardMaterial({
    color: 0xb8c0c8,
    metalness: 0.75,
    roughness: 0.35,
  });

  const doorW = LEVEL_EXIT_DOOR_WIDTH;
  const doorH = LEVEL_EXIT_DOOR_HEIGHT;
  /** Slightly wider than collision width so post-process / perspective never shows jamb light leaks. */
  const doorWVis = doorW + 0.028;
  /** Hinge at pivot; leaf origin keeps the west face of the panel at the pivot X. */
  const doorCx = doorWVis * 0.5;
  const doorCy = doorH * 0.5;

  const doorLeaf = new THREE.Group();
  doorLeaf.position.set(doorCx, doorCy, 0);

  const main = new THREE.Mesh(new THREE.BoxGeometry(doorWVis, doorH, 0.1), wood);
  doorLeaf.add(main);

  const bevel = new THREE.Mesh(
    new THREE.BoxGeometry(doorWVis * 0.9, doorH * 0.9, 0.035),
    woodDeep,
  );
  bevel.position.z = 0.045;
  doorLeaf.add(bevel);

  const railY = doorH * 0.24;
  const railGeo = new THREE.BoxGeometry(doorWVis * 0.78, 0.16, 0.02);
  const railTop = new THREE.Mesh(railGeo, woodDeep);
  railTop.position.set(0, railY, 0.058);
  doorLeaf.add(railTop);
  const railBot = new THREE.Mesh(railGeo, woodDeep);
  railBot.position.set(0, -railY, 0.058);
  doorLeaf.add(railBot);

  const stile = new THREE.Mesh(
    new THREE.BoxGeometry(0.09, doorH * 0.36, 0.018),
    woodDeep,
  );
  stile.position.set(doorWVis * 0.1, -doorH * 0.02, 0.058);
  doorLeaf.add(stile);

  const hingeGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.075, 10);
  for (let i = 0; i < 2; i++) {
    const h = new THREE.Mesh(hingeGeo, metal);
    h.rotation.z = Math.PI / 2;
    const hy = -doorH * 0.5 + 0.42 + i * (doorH - 0.84);
    h.position.set(-doorWVis * 0.5 + 0.04, hy, 0);
    doorLeaf.add(h);
  }

  const knobX = doorWVis * 0.36;
  const knobStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.028, 0.034, 0.065, 10),
    metal,
  );
  knobStem.rotation.x = Math.PI / 2;
  knobStem.position.set(knobX, 0, -0.06);
  doorLeaf.add(knobStem);

  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.092, 14, 12), metal);
  knob.position.set(knobX, 0, -0.102);
  doorLeaf.add(knob);

  const esc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, 0.015, 16),
    metal,
  );
  esc.rotation.x = Math.PI / 2;
  esc.position.set(knobX, 0, -0.048);
  doorLeaf.add(esc);

  pivot.add(doorLeaf);
  return pivot;
}

async function bootstrap(): Promise<void> {
  let wallArtTextures: THREE.Texture[] = [];
  try {
    wallArtTextures = await loadWallArtTextures();
  } catch (err) {
    console.warn("Wall art images failed to load; using procedural frames.", err);
  }

  const mats = createBackroomsMaterials(wallArtTextures);
  loadBundledMonitorStaticTexture(mats.deskMonitorStaticScreen);
  let monsterGltfTemplate: Level1MonsterGltfTemplate | null = null;
  try {
    monsterGltfTemplate = await loadLevel1MonsterGltfTemplate();
  } catch (err) {
    console.warn("Monster GLTF failed to load; using procedural mesh.", err);
  }
  const layoutSeed = layoutSeedFromUrl();
  const derived = deriveLevel1Params(layoutSeed);

  let world = new Level1World(scene, mats, layoutSeed, derived);
  const horrorAudio = new Level1HorrorAudio();
  let monster: Level1Monster | null = null;

  const keyMesh = makeKeyMesh();
  keyMesh.position.copy(derived.keyWorld);
  keyMesh.visible = false;
  scene.add(keyMesh);
  applyDebugKeyDoorXRay(keyMesh, resolveDebugKeyDoorXRayEnabled());

  const pivotPos = new THREE.Vector3();
  level1ExitDoorPivotPosition(pivotPos);
  const exitSouthInfill = buildExitSouthOpeningInfill(mats.wall, mats.trim);
  scene.add(exitSouthInfill);
  applyDebugKeyDoorXRay(exitSouthInfill, resolveDebugKeyDoorXRayEnabled());

  const exitDoorPivot = buildExitDoorVisuals();
  exitDoorPivot.position.copy(pivotPos);
  scene.add(exitDoorPivot);
  applyDebugKeyDoorXRay(exitDoorPivot, resolveDebugKeyDoorXRayEnabled());
  const EXIT_DOOR_OPEN_YAW = Math.PI * 0.52;
  let exitDoorOpen01 = 0;

  const exitCxWorld = LEVEL_EXIT_CX * CHUNK_SIZE + CHUNK_SIZE * 0.5;
  const exitSouthOuterZ = (LEVEL_EXIT_CZ + 1) * CHUNK_SIZE;
  const exitPointLight = new THREE.PointLight(0xfff8f0, 0, 36, 2);
  exitPointLight.position.set(exitCxWorld, 2.2, exitSouthOuterZ + 0.62);
  scene.add(exitPointLight);

  const exitGlowMat = new THREE.MeshBasicMaterial({
    color: 0xfffef9,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  exitGlowMat.toneMapped = false;
  const exitGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(
      LEVEL_EXIT_DOOR_WIDTH + 0.75,
      LEVEL_EXIT_DOOR_HEIGHT + 0.55,
    ),
    exitGlowMat,
  );
  exitGlow.position.set(
    exitCxWorld,
    LEVEL_EXIT_DOOR_HEIGHT * 0.5 + 0.1,
    exitSouthOuterZ + 0.12,
  );
  exitGlow.rotation.y = Math.PI;
  exitGlow.renderOrder = 3;
  scene.add(exitGlow);

  const spawnVec = new THREE.Vector3();
  Level1World.spawnPosition(spawnVec);
  camera.position.copy(spawnVec);
  Level1World.applySpawnCameraRotation(camera);

  const player = new PlayerController(camera, canvas);
  const ambience = new BackroomsAmbience();

  function onEngageGameAudio(opts?: { bypassAudioOverlay?: boolean }): void {
    if (
      touchInputForGame() &&
      !audioStartOverlayDismissed &&
      !opts?.bypassAudioOverlay
    ) {
      return;
    }
    ambience.setIosUnlockMedia(primeHtml5AudioFromGesture());
    ambience.start();
    ambience.ensureContextRunning();
    ambience.prepareLevel1Horror(horrorAudio);
    void horrorAudio.ensureBuffersLoaded();
  }

  function dismissAudioStartOverlay(): void {
    if (audioStartOverlayDismissed || !audioStartOverlayEl) return;
    audioStartOverlayDismissed = true;
    blockGlobalAudioUnlock = false;
    audioStartOverlayEl.classList.add("hidden");
    audioStartOverlayEl.setAttribute("aria-hidden", "true");
    onEngageGameAudio({ bypassAudioOverlay: true });
    if (touchInputForGame() && !player.touchNavigationActive) {
      player.setTouchNavigationActive(true);
      refreshHudEscHint();
      refreshSettingsDetailHint();
    }
    triggerPostAudioSoundHintAfterStartDismiss();
  }

  titleScreenEngageCallback = () => {
    if (touchInputForGame()) dismissAudioStartOverlay();
  };
  if (titleScreenDismissed && touchInputForGame()) {
    dismissAudioStartOverlay();
  }
  if (!touchInputForGame()) {
    onEngageGameAudio({ bypassAudioOverlay: true });
  }

  audioUnlockFromUi = () => onEngageGameAudio();

  if (touchInputForGame()) {
    const dismissOverlayFromGesture = (e: Event): void => {
      if (audioStartOverlayDismissed) return;
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      dismissAudioStartOverlay();
    };
    /* iOS WebKit: resume/start must run during touchstart when possible; touchend alone is flaky. */
    audioStartOverlayEl?.addEventListener("touchstart", dismissOverlayFromGesture, {
      passive: false,
    });
    audioStartOverlayEl?.addEventListener("pointerdown", dismissOverlayFromGesture, {
      passive: false,
    });
    const onOverlayPointerUp = (e: Event): void => {
      if (audioStartOverlayDismissed) return;
      e.preventDefault();
      e.stopPropagation();
      dismissAudioStartOverlay();
    };
    audioStartOverlayEl?.addEventListener("touchend", onOverlayPointerUp, {
      passive: false,
    });
    audioStartOverlayEl?.addEventListener("pointerup", onOverlayPointerUp);
    audioStartBtnEl?.addEventListener("click", onOverlayPointerUp);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      ambience.ensureContextRunning();
    }
  });
  window.addEventListener("pageshow", () => {
    ambience.ensureContextRunning();
  });

  const thoughtOverlay = new ThoughtOverlay();

  const hazmatReflection = createHazmatReflectionGroup();
  scene.add(hazmatReflection);

  let hasKey = false;
  let keyVisible = false;
  let exitDoorLockedDiscovered = false;
  let wasAtLockedExitDoor = false;
  let firstRoomRoarFlickerEndTime = 0;
  let prevRoarCeilingFlicker = false;
  let postKeyGlobalBlackout = false;
  let gameEnded: "none" | "win" | "lose" = "none";
  let catchTurnTimer = 0;
  let monsterDistantCueAcc = 0;

  function syncExitBeaconForOpenDoor(): void {
    const t = hasKey ? exitDoorOpen01 : 0;
    const e = t * t;
    exitPointLight.intensity = e * 8.2;
    exitGlowMat.opacity = e * 0.92;
    exitGlow.visible = e > 0.02;
  }

  const defaultVolPct = Math.round(DEFAULT_VOLUME_01 * 100);
  volSlider.value = String(defaultVolPct);
  volValue.textContent = `${defaultVolPct}%`;
  ambience.setVolume01(DEFAULT_VOLUME_01);

  const defaultSensitivityUiPct = 100;
  sensSlider.value = String(defaultSensitivityUiPct);
  sensValue.textContent = `${defaultSensitivityUiPct}%`;
  player.setMouseSensitivityPercent(defaultSensitivityUiPct);

  let settingsOpen = false;

  function showObjectiveLine(text: string, ms: number): void {
    objectiveLineEl.textContent = text;
    objectiveLineEl.classList.remove("thought-hidden");
    window.setTimeout(() => {
      objectiveLineEl.classList.add("thought-hidden");
    }, ms);
  }

  function refreshObjectivesOverlay(): void {
    objectivesTextEl.textContent = objectiveOverlayText(
      hasKey,
      exitDoorLockedDiscovered,
    );
  }

  function hideEndScreens(): void {
    endWinEl.classList.add("hidden");
    endLoseEl.classList.add("hidden");
    endWinEl.setAttribute("aria-hidden", "true");
    endLoseEl.setAttribute("aria-hidden", "true");
  }

  function syncMobileSprintButton(): void {
    if (!mobileSprintBtn) return;
    const on = player.touchSprintToggle;
    mobileSprintBtn.setAttribute("aria-pressed", on ? "true" : "false");
  }

  function showWin(): void {
    gameEnded = "win";
    player.setTouchNavigationActive(false);
    player.setTouchSprintToggle(false);
    syncMobileSprintButton();
    try {
      player.controls.unlock();
    } catch {
      /* WebKit can throw if pointer lock was never acquired. */
    }
    player.movementFrozen = true;
    player.setCutsceneLookFrozen(false);
    player.forcedYaw = null;
    horrorAudio.setChaseMusic(false);
    hideEndScreens();
    endWinEl.classList.remove("hidden");
    endWinEl.setAttribute("aria-hidden", "false");
  }

  function showLose(): void {
    gameEnded = "lose";
    player.setTouchNavigationActive(false);
    player.setTouchSprintToggle(false);
    syncMobileSprintButton();
    try {
      player.controls.unlock();
    } catch {
      /* WebKit can throw if pointer lock was never acquired. */
    }
    player.movementFrozen = true;
    player.setCutsceneLookFrozen(false);
    player.forcedYaw = null;
    horrorAudio.setChaseMusic(false);
    hideEndScreens();
    endLoseEl.classList.remove("hidden");
    endLoseEl.setAttribute("aria-hidden", "false");
  }

  hideEndScreens();

  function refreshHudEscHint(): void {
    if (settingsOpen) {
      hudEscHintEl.textContent = isMobileTouchUi()
        ? "Resume or Esc closes settings"
        : "Esc or Resume closes settings";
      return;
    }
    if (player.playInputActive()) {
      hudEscHintEl.textContent = isMobileTouchUi()
        ? "Gear or Esc opens settings"
        : "Press Esc for settings";
      return;
    }
    hudEscHintEl.textContent = isMobileTouchUi()
      ? "Tap the view + D-pad to play · Gear opens settings"
      : "Esc opens settings";
  }

  function refreshSettingsDetailHint(): void {
    if (settingsOpen) {
      settingsDetailHintEl.textContent = isMobileTouchUi()
        ? "Paused — adjust volume and sensitivity below. Resume or Esc to close."
        : "Paused — adjust volume, mouse sensitivity, and mute below. Resume or Esc to close, then click the game view to continue.";
      return;
    }
    if (player.playInputActive()) {
      settingsDetailHintEl.textContent =
        "5×5 rooms. Reach the far exit — it is locked until you find the key. Shift sprint · Something wakes up after you take the key.";
      return;
    }
    settingsDetailHintEl.textContent = isMobileTouchUi()
      ? "Tap and drag on the view to look · D-pad to move · Gear opens settings. Esc works if you have a keyboard."
      : "Click the game view to look around (pointer lock). Esc opens this menu anytime.";
  }

  function engageMobilePlay(): void {
    if (!isMobileTouchUi()) return;
    if (settingsOpen || gameEnded !== "none") return;
    const first = !player.touchNavigationActive;
    if (first) {
      player.setTouchNavigationActive(true);
      refreshHudEscHint();
      refreshSettingsDetailHint();
    }
    /* Every gesture: iOS only unlocks/resumes audio from within the tap handler. */
    onEngageGameAudio();
  }

  function syncMuteButton(): void {
    const m = ambience.getMuted();
    muteBtn.textContent = m ? "Unmute" : "Mute";
    muteBtn.dataset.muted = m ? "true" : "false";
  }

  function setVolumeLabel(): void {
    volValue.textContent = `${volSlider.valueAsNumber}%`;
  }

  function openSettings(): void {
    settingsOpen = true;
    settingsEl.classList.remove("hidden");
    settingsEl.setAttribute("aria-hidden", "false");
    player.pauseMovementForMenu = true;
    player.controls.unlock();
    refreshHudEscHint();
    refreshSettingsDetailHint();
  }

  function closeSettings(): void {
    settingsOpen = false;
    settingsEl.classList.add("hidden");
    settingsEl.setAttribute("aria-hidden", "true");
    player.pauseMovementForMenu = false;
    if (isMobileTouchUi() && player.touchNavigationActive) {
      onEngageGameAudio();
    }
    refreshHudEscHint();
    refreshSettingsDetailHint();
  }

  function toggleSettings(): void {
    if (settingsOpen) closeSettings();
    else openSettings();
  }

  function restartGame(): void {
    footstepCooldown = 0;
    monsterStepAcc = 0;
    thoughtOverlay.reset();
    player.setTouchNavigationActive(false);
    player.setTouchSprintToggle(false);
    syncMobileSprintButton();
    player.pauseMovementForMenu = false;
    player.controls.unlock();
    player.movementFrozen = false;
    player.setCutsceneLookFrozen(false);
    player.forcedYaw = null;
    hideEndScreens();
    gameEnded = "none";
    hasKey = false;
    keyVisible = false;
    exitDoorLockedDiscovered = false;
    wasAtLockedExitDoor = false;
    keyMesh.visible = false;
    firstRoomRoarFlickerEndTime = 0;
    prevRoarCeilingFlicker = false;
    postKeyGlobalBlackout = false;
    snapLevelAtmosphereNormal();
    catchTurnTimer = 0;
    monsterDistantCueAcc = 0;
    horrorAudio.setChaseMusic(false);
    refreshObjectivesOverlay();

    world.dispose();
    world = new Level1World(scene, mats, layoutSeed, derived);
    Level1World.spawnPosition(spawnVec);
    camera.position.copy(spawnVec);
    Level1World.applySpawnCameraRotation(camera);

    if (monster) {
      scene.remove(monster.mesh);
      monster = null;
    }
    applyDebugKeyDoorXRay(keyMesh, resolveDebugKeyDoorXRayEnabled());
    applyDebugKeyDoorXRay(exitSouthInfill, resolveDebugKeyDoorXRayEnabled());
    applyDebugKeyDoorXRay(exitDoorPivot, resolveDebugKeyDoorXRayEnabled());

    keyMesh.position.copy(derived.keyWorld);

    exitDoorOpen01 = 0;
    exitDoorPivot.rotation.y = 0;
    syncExitBeaconForOpenDoor();

    closeSettings();
    settingsDetailHintEl.textContent = isMobileTouchUi()
      ? "Game restarted — tap the view or D-pad to continue · Gear or Esc opens settings"
      : "Game restarted — click the game view to enter · Esc opens settings";
  }

  type DpadDir = "up" | "down" | "left" | "right";
  const dpadState: Record<DpadDir, boolean> = {
    up: false,
    down: false,
    left: false,
    right: false,
  };

  const dpadRoot = mobileTouchUiEl?.querySelector<HTMLElement>(".mobile-dpad");
  if (dpadRoot) {
    dpadRoot.querySelectorAll<HTMLButtonElement>("[data-dpad]").forEach((btn) => {
      const dir = btn.dataset.dpad as DpadDir;
      const release = (): void => {
        dpadState[dir] = false;
      };
      /* touchstart: Web Audio unlock must run in the real touch stack (Pointer Events can be too late on iOS). */
      btn.addEventListener(
        "touchstart",
        () => {
          engageMobilePlay();
        },
        { passive: true },
      );
      btn.addEventListener("pointerdown", (e: PointerEvent) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        e.preventDefault();
        btn.setPointerCapture(e.pointerId);
        dpadState[dir] = true;
        engageMobilePlay();
      });
      btn.addEventListener("pointerup", release);
      btn.addEventListener("pointercancel", release);
      btn.addEventListener("lostpointercapture", release);
    });
  }

  mobileSettingsBtn?.addEventListener("touchstart", () => onEngageGameAudio(), {
    passive: true,
  });
  mobileSettingsBtn?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSettings();
  });

  mobileSprintBtn?.addEventListener("touchstart", () => onEngageGameAudio(), {
    passive: true,
  });
  mobileSprintBtn?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    player.toggleTouchSprint();
    syncMobileSprintButton();
  });

  let touchLookId: number | null = null;
  let lastTouchX = 0;
  let lastTouchY = 0;

  canvas.addEventListener(
    "touchstart",
    (e) => {
      if (!touchInputForGame() || settingsOpen || gameEnded !== "none") return;
      /* First finger on the canvas = look; other fingers can use the D-pad at the same time. */
      if (touchLookId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      if (isMobileTouchUi()) {
        engageMobilePlay();
      } else {
        if (!player.touchNavigationActive) {
          player.setTouchNavigationActive(true);
          refreshHudEscHint();
          refreshSettingsDetailHint();
        }
        onEngageGameAudio();
      }
      touchLookId = t.identifier;
      lastTouchX = t.clientX;
      lastTouchY = t.clientY;
    },
    { passive: true },
  );

  canvas.addEventListener(
    "touchmove",
    (e) => {
      if (!touchInputForGame() || touchLookId === null) return;
      const t = Array.from(e.touches).find((x) => x.identifier === touchLookId);
      if (!t) return;
      e.preventDefault();
      const dx = t.clientX - lastTouchX;
      const dy = t.clientY - lastTouchY;
      lastTouchX = t.clientX;
      lastTouchY = t.clientY;
      player.applyTouchLookDelta(dx, dy);
    },
    { passive: false },
  );

  canvas.addEventListener(
    "touchend",
    (e) => {
      if (touchLookId !== null) {
        for (let i = 0; i < e.changedTouches.length; i++) {
          if (e.changedTouches[i]!.identifier === touchLookId) {
            touchLookId = null;
            break;
          }
        }
      }
      if (touchInputForGame() && !settingsOpen && gameEnded === "none") {
        ambience.ensureContextRunning();
      }
    },
    { passive: true },
  );

  canvas.addEventListener(
    "touchcancel",
    () => {
      touchLookId = null;
    },
    { passive: true },
  );

  canvas.addEventListener("click", () => {
    if (settingsOpen) return;
    if (gameEnded !== "none") return;
    if (isMobileTouchUi()) return;
    if (!player.controls.isLocked) player.controls.lock();
  });

  player.controls.addEventListener("lock", () => {
    if (settingsOpen) return;
    onEngageGameAudio();
    refreshHudEscHint();
    refreshSettingsDetailHint();
  });
  player.controls.addEventListener("unlock", () => {
    if (settingsOpen) return;
    refreshHudEscHint();
    refreshSettingsDetailHint();
  });

  volSlider.addEventListener("input", () => {
    setVolumeLabel();
    ambience.setVolume01(volSlider.valueAsNumber / 100);
    if (ambience.getMuted()) {
      ambience.setMuted(false);
      syncMuteButton();
    }
  });

  function setSensitivityLabel(): void {
    sensValue.textContent = `${sensSlider.valueAsNumber}%`;
  }

  sensSlider.addEventListener("input", () => {
    setSensitivityLabel();
    player.setMouseSensitivityPercent(sensSlider.valueAsNumber);
  });

  muteBtn.addEventListener("click", () => {
    ambience.toggleMuted();
    syncMuteButton();
  });

  restartBtn.addEventListener("click", () => {
    restartGame();
  });

  resumeBtn.addEventListener("click", () => {
    closeSettings();
  });

  window.addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      if (e.code !== "Escape" || e.repeat) return;
      e.preventDefault();
      if (audioStartOverlayVisible()) {
        dismissAudioStartOverlay();
        return;
      }
      toggleSettings();
    },
    true,
  );

  function applyRendererDrawingBufferSize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const bw = Math.max(1, Math.floor(w * INTERNAL_RENDER_SCALE));
    const bh = Math.max(1, Math.floor(h * INTERNAL_RENDER_SCALE));
    camera.aspect = w / h;
    camera.fov = verticalFovDegForAspect(camera.aspect);
    camera.updateProjectionMatrix();
    renderer.setSize(bw, bh, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    screenComposer.setSize(bw, bh);
    screenComposer.setPixelRatio(renderer.getPixelRatio());
  }

  window.addEventListener("resize", applyRendererDrawingBufferSize);

  const clock = new THREE.Clock();

  let footstepCooldown = 0;
  let monsterStepAcc = 0;

  function updateSettingsCoordsLine(): void {
    const cell = ChunkWorld.cell(camera.position.x, camera.position.z);
    settingsCoordsEl.textContent = `Sector ${cell.cx}, ${cell.cz} · ${world.loadedChunkCount} rooms · ceiling ${WALL_HEIGHT.toFixed(1)}m`;
  }

  function pointInExit(px: number, py: number, pz: number): boolean {
    const a = derived.exitMin;
    const b = derived.exitMax;
    return (
      px >= a.x &&
      px <= b.x &&
      py >= a.y &&
      py <= b.y &&
      pz >= a.z &&
      pz <= b.z
    );
  }

  /** Player is in the exit room, close to the south doorway, before the key exists. */
  function isPlayerAtLockedExitDoor(px: number, py: number, pz: number): boolean {
    if (py < 0.45 || py > 2.95) return false;
    const flat = level1ExitDoorCollisionAABBs();
    const minX = flat[0]!;
    const minZ = flat[2]!;
    const maxX = flat[3]!;
    const padX = 0.55;
    const depthNorth = 2.85;
    return (
      px >= minX - padX &&
      px <= maxX + padX &&
      pz >= minZ - depthNorth &&
      pz <= minZ + 0.42
    );
  }

  function tick(): void {
    const timeSec = performance.now() * 0.001;

    if (settingsOpen) {
      const menuDt = Math.min(clock.getDelta(), 0.05);
      world.syncFrameDerivedCaches();
      world.updateCeilingAnimations(timeSec, false, null, null, postKeyGlobalBlackout);
      updateLevelBlackoutAtmosphere(menuDt, postKeyGlobalBlackout);
      ambience.updateDeskPhones(world.getDeskPhoneRecords(), camera);
      ambience.updateDeskStaticMonitors(
        world.getDeskStaticMonitorRecords(),
        camera,
      );
      ambience.updateCeilingFanProximity(
        world.getCeilingFanWorldPositions(),
        camera.position.x,
        camera.position.y,
        camera.position.z,
      );
      updateHazmatReflection(camera, hazmatReflection);
      updateSettingsCoordsLine();
      thoughtOverlay.update(
        0,
        camera,
        world.getThoughtProbes(),
        world.getDeskPhoneRecords(),
        timeSec,
        thoughtLineEl,
        false,
      );
      liminalWarpPass.uniforms.uTime.value = timeSec;
      syncExitBeaconForOpenDoor();
      screenComposer.render();
      incrementMirrorRenderGen();
      requestAnimationFrame(tick);
      return;
    }

    const dt = Math.min(clock.getDelta(), 0.05);
    world.update(camera.position.x, camera.position.z);
    world.syncFrameDerivedCaches();
    const roarCeilingFlicker =
      firstRoomRoarFlickerEndTime > 0 && timeSec < firstRoomRoarFlickerEndTime;
    if (prevRoarCeilingFlicker && !roarCeilingFlicker) {
      world.restoreCeilingAfterIntroRoarFlicker();
      if (hasKey) {
        ambience.playLightBulbExplosion();
        postKeyGlobalBlackout = true;
      }
    }
    prevRoarCeilingFlicker = roarCeilingFlicker;
    world.updateCeilingAnimations(
      timeSec,
      roarCeilingFlicker,
      gameEnded === "none" && monster ? monster.x : null,
      gameEnded === "none" && monster ? monster.z : null,
      postKeyGlobalBlackout,
    );
    updateLevelBlackoutAtmosphere(dt, postKeyGlobalBlackout);

    const chunkSolids = world.getCollisionAABBs();
    const exitInfill = level1ExitSouthInfillCollisionAABBs();
    const exitDoorExtra = hasKey ? [] : level1ExitDoorCollisionAABBs();
    const solids = [...chunkSolids, ...exitInfill, ...exitDoorExtra];

    if (gameEnded === "none") {
      if (isMobileTouchUi()) {
        let vf = 0;
        let vs = 0;
        if (dpadState.up) vf += 1;
        if (dpadState.down) vf -= 1;
        if (dpadState.right) vs += 1;
        if (dpadState.left) vs -= 1;
        player.setVirtualMoveAxes(vf, vs);
      } else {
        player.setVirtualMoveAxes(0, 0);
      }

      const { moveDist, sprint } = player.update(dt, () => solids);

      const atLockedExitDoor = isPlayerAtLockedExitDoor(
        camera.position.x,
        camera.position.y,
        camera.position.z,
      );
      if (
        player.playInputActive() &&
        !hasKey &&
        atLockedExitDoor &&
        !wasAtLockedExitDoor
      ) {
        ambience.playDoorHandleLocked();
      }
      wasAtLockedExitDoor = atLockedExitDoor;

      if (
        player.playInputActive() &&
        !exitDoorLockedDiscovered &&
        !hasKey &&
        atLockedExitDoor
      ) {
        exitDoorLockedDiscovered = true;
        keyVisible = true;
        keyMesh.visible = true;
        refreshObjectivesOverlay();
        showObjectiveLine("Locked — I need a key.", 4000);
      }

      if (keyVisible) {
        keyMesh.position.y = derived.keyWorld.y + Math.sin(timeSec * 2.1) * 0.08;
        keyMesh.rotation.y = timeSec * 0.9;
        const kdx = keyMesh.position.x - camera.position.x;
        const kdz = keyMesh.position.z - camera.position.z;
        if (Math.hypot(kdx, kdz) < 1.35) {
          hasKey = true;
          keyVisible = false;
          keyMesh.visible = false;
          ambience.playKeyChaChing();
          horrorAudio.playFirstRoomExit();
          firstRoomRoarFlickerEndTime =
            timeSec + horrorAudio.firstRoomExitFlickerDurationSec();
          showObjectiveLine("OMG what was that?!", 4200);
          window.setTimeout(() => {
            if (gameEnded === "none") {
              showObjectiveLine(
                "The exit door should open now — get to the far corner.",
                4800,
              );
            }
          }, 3800);
          let spawn = pickMonsterSpawnXZ(chunkSolids);
          spawn = refineMonsterSpawnIfOverlapping(spawn.x, spawn.z, chunkSolids);
          monster = new Level1Monster(layoutSeed, spawn.x, spawn.z, monsterGltfTemplate);
          monster.mesh.position.set(monster.x, 0, monster.z);
          monster.onDeaggro = () => horrorAudio.setChaseMusic(false);
          monsterDistantCueAcc = 0;
          scene.add(monster.mesh);
          applyDebugMonsterXRay(monster.mesh, resolveDebugMonsterXRayEnabled());
          refreshObjectivesOverlay();
        }
      }

      const monsterDoorExtra = hasKey ? [] : level1ExitDoorCollisionAABBs();
      const monsterSolids = [...chunkSolids, ...exitInfill, ...monsterDoorExtra];

      let mOut: { dist: number; moveDist: number; playerCaught: boolean } | null =
        null;
      if (monster) {
        mOut = monster.update(
          dt,
          camera.position.x,
          camera.position.z,
          monsterSolids,
        );

        if (monster.consumeAggroEnter()) {
          horrorAudio.playAggroYell();
          horrorAudio.setChaseMusic(true);
        }

        horrorAudio.tickMonsterEncounterMix(mOut.dist, monster.aggro);
        horrorAudio.updateGrunts(dt, mOut.dist);

        if (mOut.dist < CHUNK_SIZE * 2.08 && mOut.moveDist > 0.003) {
          monsterStepAcc += mOut.moveDist;
          const stepNeed = monster.aggro ? 0.31 : 0.46;
          if (monsterStepAcc >= stepNeed) {
            monsterStepAcc = 0;
            horrorAudio.playMonsterFootstep(monster.aggro);
          }
        } else {
          monsterStepAcc = 0;
        }

        if (monster.catchPhase === "turn" || monster.catchPhase === "lunge") {
          player.movementFrozen = true;
        }
        if (monster.catchPhase === "turn") {
          player.setCutsceneLookFrozen(true);
          const dx = monster.x - camera.position.x;
          const dz = monster.z - camera.position.z;
          /* Match `Level1World.applySpawnCameraRotation`: camera forward uses atan2(dx,dz)+π. */
          let yaw = Math.atan2(dx, dz) + Math.PI;
          while (yaw > Math.PI) yaw -= Math.PI * 2;
          while (yaw < -Math.PI) yaw += Math.PI * 2;
          player.forcedYaw = yaw;
          player.applyForcedYawLerp(dt);
          catchTurnTimer += dt;
          let dy = player.forcedYaw - camera.rotation.y;
          while (dy > Math.PI) dy -= Math.PI * 2;
          while (dy < -Math.PI) dy += Math.PI * 2;
          if (catchTurnTimer > 0.35 && Math.abs(dy) < 0.14) {
            monster.beginLunge();
            catchTurnTimer = 0;
            player.forcedYaw = null;
            player.setCutsceneLookFrozen(true);
          }
        }
        if (monster.catchPhase === "lunge") {
          player.setCutsceneLookFrozen(true);
        }

        monsterDistantCueAcc += dt;
        if (monsterDistantCueAcc >= 30) {
          monsterDistantCueAcc = 0;
          horrorAudio.playDistantMonsterRumble();
        }
      } else {
        monsterStepAcc = 0;
        horrorAudio.updateGrunts(dt, 999);
      }

      if (
        monster &&
        mOut &&
        (mOut.playerCaught || monster.catchPhase === "done")
      ) {
        showLose();
      } else if (
        hasKey &&
        pointInExit(camera.position.x, camera.position.y, camera.position.z)
      ) {
        showWin();
      }

      const moving = moveDist > 0.004;
      if (moving && player.playInputActive()) {
        footstepCooldown -= dt;
        if (footstepCooldown <= 0) {
          ambience.playFootstep(sprint);
          footstepCooldown = sprint
            ? 0.28 + Math.random() * 0.05
            : 0.4 + Math.random() * 0.09;
        }
      } else {
        footstepCooldown = 0;
      }
    } else {
      keyMesh.rotation.y = timeSec * 0.9;
    }

    if (hasKey && exitDoorOpen01 < 1) {
      exitDoorOpen01 = Math.min(1, exitDoorOpen01 + dt / 0.42);
      exitDoorPivot.rotation.y = exitDoorOpen01 * EXIT_DOOR_OPEN_YAW;
    }

    updateSettingsCoordsLine();

    ambience.updateDeskPhones(world.getDeskPhoneRecords(), camera);
    ambience.updateDeskStaticMonitors(
      world.getDeskStaticMonitorRecords(),
      camera,
    );
    ambience.updateCeilingFanProximity(
      world.getCeilingFanWorldPositions(),
      camera.position.x,
      camera.position.y,
      camera.position.z,
    );

    updateHazmatReflection(camera, hazmatReflection);

    thoughtOverlay.update(
      dt,
      camera,
      world.getThoughtProbes(),
      world.getDeskPhoneRecords(),
      timeSec,
      thoughtLineEl,
      player.playInputActive() && gameEnded === "none",
    );

    liminalWarpPass.uniforms.uTime.value = timeSec;
    syncExitBeaconForOpenDoor();
    screenComposer.render();
    incrementMirrorRenderGen();
    requestAnimationFrame(tick);
  }

  syncMuteButton();
  syncMobileSprintButton();
  refreshHudEscHint();
  refreshSettingsDetailHint();
  refreshObjectivesOverlay();
  world.update(camera.position.x, camera.position.z);
  applyRendererDrawingBufferSize();
  requestAnimationFrame(tick);
}

void bootstrap();
