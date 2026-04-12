import * as THREE from "three";

function createMonitorStaticPlaceholderTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const d = img.data;
  let leak = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const wn = Math.random() * 2 - 1;
      leak = leak * 0.82 + wn * 0.18;
      const v = Math.max(0, Math.min(255, 90 + leak * 95));
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = "rgba(0,0,0,0.12)";
  for (let y = 0; y < h; y += 2) {
    ctx.fillRect(0, y, w, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWallpaperTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#d6c9a8";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(140, 120, 80, 0.22)";
  ctx.lineWidth = 1;
  const step = 16;
  for (let x = 0; x <= w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }
  ctx.fillStyle = "rgba(90, 70, 40, 0.06)";
  for (let i = 0; i < 400; i++) {
    const px = Math.random() * w;
    const py = Math.random() * h;
    ctx.fillRect(px, py, 1, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCarpetTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  /* Yellowed office pile — sickly tan base (Backrooms). */
  const g = ctx.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#a8986e");
  g.addColorStop(0.45, "#8f7d52");
  g.addColorStop(1, "#7a6a48");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  /* Low-frequency mottling. */
  for (let i = 0; i < 12000; i++) {
    const t = Math.random();
    const c = 95 + t * 55;
    const yBias = 1.02 + Math.random() * 0.18;
    ctx.fillStyle = `rgba(${c},${c * yBias * 0.88},${c * 0.52},0.09)`;
    const s = 1 + Math.floor(Math.random() * 3);
    ctx.fillRect(Math.random() * w, Math.random() * h, s, s);
  }

  /* Worn traffic / vacuum streaks. */
  ctx.globalAlpha = 0.14;
  for (let s = 0; s < 28; s++) {
    const x0 = Math.random() * w;
    const y0 = Math.random() * h;
    ctx.strokeStyle = `rgba(55,48,32,${0.25 + Math.random() * 0.35})`;
    ctx.lineWidth = 0.8 + Math.random() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + (Math.random() - 0.5) * 40, y0 + h * 0.35 + Math.random() * h * 0.4);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  /* Water / chemical stains. */
  for (let i = 0; i < 18; i++) {
    const cx = Math.random() * w;
    const cy = Math.random() * h;
    const rx = 8 + Math.random() * 38;
    const ry = 6 + Math.random() * 28;
    ctx.fillStyle = `rgba(72, 82, 58, ${0.08 + Math.random() * 0.12})`;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, Math.random() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  /* Faint institutional grid (subtle). */
  ctx.strokeStyle = "rgba(100, 92, 68, 0.045)";
  ctx.lineWidth = 1;
  const step = 32;
  for (let x = 0; x <= w; x += step) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }
  for (let y = 0; y <= h; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(w, y + 0.5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCarpetRoughnessTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#b8b0a0";
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 6000; i++) {
    const v = 160 + Math.random() * 95;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

export type BackroomsMaterials = {
  wall: THREE.MeshStandardMaterial;
  floor: THREE.MeshStandardMaterial;
  /** Bright emissive “screen” strip on ringing desk phones (body stays dark). */
  deskPhoneRinging: THREE.MeshStandardMaterial;
  /** Dead CRT housing — all faces except the screen. */
  deskMonitorBezel: THREE.MeshStandardMaterial;
  /** Front face only: static / snow map (placeholder → bundled CC0 noise). */
  deskMonitorStaticScreen: THREE.MeshStandardMaterial;
  /** Loose paper sheets on desks. */
  deskPaper: THREE.MeshStandardMaterial;
  /** Desk pen modeled as a yellow wood pencil. */
  deskPencil: THREE.MeshStandardMaterial;
  ceiling: THREE.MeshStandardMaterial;
  lightPanel: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  furnitureWood: THREE.MeshStandardMaterial;
  furnitureMetal: THREE.MeshStandardMaterial;
  furnitureFabric: THREE.MeshStandardMaterial;
  furniturePlastic: THREE.MeshStandardMaterial;
  furnitureMisc: THREE.MeshStandardMaterial;
  pictureFrame: THREE.MeshStandardMaterial;
  /** Shared materials for framed wall art (do not dispose per chunk). */
  wallArtPictureMats: readonly THREE.MeshStandardMaterial[];
  dispose: () => void;
};

export function createBackroomsMaterials(
  wallArtTextures: readonly THREE.Texture[] = [],
): BackroomsMaterials {
  const wallpaper = makeWallpaperTexture();
  wallpaper.repeat.set(4, 4);

  const carpet = makeCarpetTexture();
  carpet.repeat.set(8, 8);

  const carpetRough = makeCarpetRoughnessTexture();
  carpetRough.repeat.set(8, 8);

  const wall = new THREE.MeshStandardMaterial({
    map: wallpaper,
    roughness: 0.92,
    metalness: 0,
    color: new THREE.Color("#f5eede"),
  });

  const floor = new THREE.MeshStandardMaterial({
    map: carpet,
    roughnessMap: carpetRough,
    roughness: 1,
    metalness: 0,
    color: new THREE.Color("#9d8c62"),
  });

  const deskPhoneRinging = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f4f4f2"),
    roughness: 0.42,
    metalness: 0,
    emissive: new THREE.Color("#ffffff"),
    emissiveIntensity: 0.72,
  });

  const deskMonitorBezel = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#030303"),
    roughness: 0.72,
    metalness: 0.12,
  });

  const monitorStaticTex = createMonitorStaticPlaceholderTexture();
  const deskMonitorStaticScreen = new THREE.MeshStandardMaterial({
    map: monitorStaticTex,
    emissiveMap: monitorStaticTex,
    color: new THREE.Color("#ffffff"),
    emissive: new THREE.Color("#ffffff"),
    emissiveIntensity: 0.38,
    roughness: 0.5,
    metalness: 0.06,
  });

  const deskPaper = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#f7f6f2"),
    roughness: 0.88,
    metalness: 0,
  });

  const deskPencil = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#e4b84a"),
    roughness: 0.62,
    metalness: 0.04,
  });

  const ceiling = new THREE.MeshStandardMaterial({
    roughness: 0.9,
    metalness: 0,
    color: new THREE.Color("#e2d9c8"),
  });

  const lightPanel = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#fff8e8"),
    emissive: new THREE.Color("#fff0c8"),
    emissiveIntensity: 1.28,
    roughness: 0.55,
    metalness: 0,
  });

  const trim = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#8a7a62"),
    roughness: 0.85,
    metalness: 0.05,
  });

  const furnitureWood = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#6a4a2e"),
    roughness: 0.88,
    metalness: 0,
  });

  const furnitureMetal = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#4a4c52"),
    roughness: 0.42,
    metalness: 0.55,
  });

  const furnitureFabric = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#5c4a58"),
    roughness: 0.94,
    metalness: 0,
  });

  const furniturePlastic = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#2a3038"),
    roughness: 0.55,
    metalness: 0.08,
  });

  const furnitureMisc = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#1c1e22"),
    roughness: 0.65,
    metalness: 0.15,
  });

  const pictureFrame = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#3a3228"),
    roughness: 0.78,
    metalness: 0.12,
  });

  const wallArtPictureMats = wallArtTextures.map(
    (map) =>
      new THREE.MeshStandardMaterial({
        map,
        roughness: 0.78,
        metalness: 0,
        color: new THREE.Color("#ffffff"),
      }),
  );

  return {
    wall,
    floor,
    deskPhoneRinging,
    deskMonitorBezel,
    deskMonitorStaticScreen,
    deskPaper,
    deskPencil,
    ceiling,
    lightPanel,
    trim,
    furnitureWood,
    furnitureMetal,
    furnitureFabric,
    furniturePlastic,
    furnitureMisc,
    pictureFrame,
    wallArtPictureMats,
    dispose: () => {
      wallpaper.dispose();
      carpet.dispose();
      carpetRough.dispose();
      wall.dispose();
      floor.dispose();
      deskPhoneRinging.dispose();
      deskMonitorBezel.dispose();
      if (deskMonitorStaticScreen.map) deskMonitorStaticScreen.map.dispose();
      deskMonitorStaticScreen.dispose();
      deskPaper.dispose();
      deskPencil.dispose();
      ceiling.dispose();
      lightPanel.dispose();
      trim.dispose();
      furnitureWood.dispose();
      furnitureMetal.dispose();
      furnitureFabric.dispose();
      furniturePlastic.dispose();
      furnitureMisc.dispose();
      pictureFrame.dispose();
      for (const m of wallArtPictureMats) m.dispose();
      for (const t of wallArtTextures) t.dispose();
    },
  };
}
