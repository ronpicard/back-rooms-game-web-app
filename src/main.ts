import * as THREE from "three";
import { createBackroomsMaterials } from "./game/materials";
import { CHUNK_SIZE, WALL_HEIGHT } from "./game/chunkBuilder";
import { ChunkWorld } from "./game/ChunkWorld";
import { PlayerController } from "./game/PlayerController";
import { BackroomsAmbience, DEFAULT_VOLUME_01 } from "./game/backroomsAmbience";
import {
  createHazmatReflectionGroup,
  updateHazmatReflection,
} from "./game/hazmatReflection";
import { loadWallArtTextures } from "./game/loadWallArt";
import { ThoughtOverlay } from "./game/thoughtOverlay";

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

const SPAWN_X = CHUNK_SIZE * 0.5;
const SPAWN_Z = CHUNK_SIZE * 0.5;
const SPAWN_Y = 1.62;

/** Internal framebuffer scale (1 = full res). Lower = faster, slightly softer image. */
const INTERNAL_RENDER_SCALE = 0.72;
/** Cap device pixel ratio so 4K/Retina does not multiply cost too aggressively. */
const MAX_PIXEL_RATIO = 1.2;

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: false,
  powerPreference: "high-performance",
  stencil: false,
  depth: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color("#d2c9a8");
scene.fog = new THREE.FogExp2(0xddd2b8, 0.036);

const camera = new THREE.PerspectiveCamera(
  72,
  window.innerWidth / window.innerHeight,
  0.08,
  85,
);
camera.position.set(SPAWN_X, SPAWN_Y, SPAWN_Z);
camera.layers.disable(1);

scene.add(new THREE.HemisphereLight(0xfff4e6, 0x3a3020, 0.44));
scene.add(new THREE.AmbientLight(0xfff0dc, 0.3));

async function bootstrap(): Promise<void> {
  let wallArtTextures: THREE.Texture[] = [];
  try {
    wallArtTextures = await loadWallArtTextures();
  } catch (err) {
    console.warn("Wall art images failed to load; using procedural frames.", err);
  }

  const mats = createBackroomsMaterials(wallArtTextures);
  /** Radius 2, Manhattan 2 → fewer sectors than cap 3; less geometry / mirrors loaded at once. */
  const world = new ChunkWorld(scene, mats, 2, 2);

const player = new PlayerController(camera, canvas);
const ambience = new BackroomsAmbience();
const thoughtOverlay = new ThoughtOverlay();

const hazmatReflection = createHazmatReflectionGroup();
scene.add(hazmatReflection);

  const defaultVolPct = Math.round(DEFAULT_VOLUME_01 * 100);
  volSlider.value = String(defaultVolPct);
  volValue.textContent = `${defaultVolPct}%`;
  ambience.setVolume01(DEFAULT_VOLUME_01);

  const defaultSensitivityUiPct = 100;
  sensSlider.value = String(defaultSensitivityUiPct);
  sensValue.textContent = `${defaultSensitivityUiPct}%`;
  player.setMouseSensitivityPercent(defaultSensitivityUiPct);

  let settingsOpen = false;

function refreshHudEscHint(): void {
  if (settingsOpen) {
    hudEscHintEl.textContent = "Esc or Resume closes settings";
    return;
  }
  if (player.controls.isLocked) {
    hudEscHintEl.textContent = "Press Esc for settings";
    return;
  }
  hudEscHintEl.textContent = "Esc opens settings";
}

function refreshSettingsDetailHint(): void {
  if (settingsOpen) {
    settingsDetailHintEl.textContent =
      "Paused — adjust volume, mouse sensitivity, and mute below. Resume or Esc to close, then click the game view to continue.";
    return;
  }
  if (player.controls.isLocked) {
    settingsDetailHintEl.textContent =
      "WASD move · Shift sprint · Mouse look · Ambient sound while playing";
    return;
  }
  settingsDetailHintEl.textContent =
    "Click the game view to look around (pointer lock). Esc opens this menu anytime.";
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
  player.controls.unlock();
  refreshHudEscHint();
  refreshSettingsDetailHint();
}

function closeSettings(): void {
  settingsOpen = false;
  settingsEl.classList.add("hidden");
  settingsEl.setAttribute("aria-hidden", "true");
  refreshHudEscHint();
  refreshSettingsDetailHint();
}

function toggleSettings(): void {
  if (settingsOpen) closeSettings();
  else openSettings();
}

function restartGame(): void {
  footstepCooldown = 0;
  thoughtOverlay.reset();
  player.controls.unlock();
  camera.position.set(SPAWN_X, SPAWN_Y, SPAWN_Z);
  camera.rotation.set(0, 0, 0);
  world.dispose();
  world.update(camera.position.x, camera.position.z);
  closeSettings();
  settingsDetailHintEl.textContent =
    "Game restarted — click the game view to enter · Esc opens settings";
}

canvas.addEventListener("click", () => {
  if (settingsOpen) return;
  if (!player.controls.isLocked) player.controls.lock();
});

player.controls.addEventListener("lock", () => {
  if (settingsOpen) return;
  refreshHudEscHint();
  refreshSettingsDetailHint();
  ambience.start();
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
  camera.updateProjectionMatrix();
  renderer.setSize(bw, bh, false);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
}

window.addEventListener("resize", applyRendererDrawingBufferSize);

const clock = new THREE.Clock();

/** Time until the next footstep while moving (walk / sprint cadence). */
let footstepCooldown = 0;

function updateSettingsCoordsLine(): void {
  const cell = ChunkWorld.cell(camera.position.x, camera.position.z);
  settingsCoordsEl.textContent = `Sector ${cell.cx}, ${cell.cz} · loaded ${world.loadedChunkCount} areas · ceiling ${WALL_HEIGHT.toFixed(1)}m`;
}

function tick(): void {
  if (settingsOpen) {
    clock.getDelta();
    world.syncFrameDerivedCaches();
    world.updateCeilingAnimations(performance.now() * 0.001);
    ambience.updateDeskPhones(
      world.getDeskPhoneRecords(),
      camera,
      performance.now() * 0.001,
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
      performance.now() * 0.001,
      thoughtLineEl,
      false,
    );
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
    return;
  }

  const dt = Math.min(clock.getDelta(), 0.05);
  world.update(camera.position.x, camera.position.z);
  world.syncFrameDerivedCaches();
  world.updateCeilingAnimations(performance.now() * 0.001);
  const { moveDist, sprint } = player.update(dt, () =>
    world.getCollisionAABBs(),
  );

  const moving = moveDist > 0.004;
  if (moving && player.controls.isLocked) {
    footstepCooldown -= dt;
    if (footstepCooldown <= 0) {
      ambience.playFootstep(sprint);
      footstepCooldown = sprint
        ? 0.26 + Math.random() * 0.05
        : 0.37 + Math.random() * 0.09;
    }
  } else {
    footstepCooldown = 0;
  }

  updateSettingsCoordsLine();

  ambience.updateDeskPhones(
    world.getDeskPhoneRecords(),
    camera,
    performance.now() * 0.001,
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
    performance.now() * 0.001,
    thoughtLineEl,
    player.controls.isLocked,
  );

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

syncMuteButton();
  refreshHudEscHint();
  refreshSettingsDetailHint();
  world.update(camera.position.x, camera.position.z);
  applyRendererDrawingBufferSize();
  requestAnimationFrame(tick);
}

void bootstrap();
