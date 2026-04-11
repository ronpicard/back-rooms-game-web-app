import * as THREE from "three";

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

/** Drab commercial broadloom: gray-brown base, mottled wear, muted fiber mix. */
function makeCarpetTexture(): THREE.CanvasTexture {
  const w = 160;
  const h = 160;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#545047";
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 32; i++) {
    const gx = Math.random() * w;
    const gy = Math.random() * h;
    const rad = 14 + Math.random() * 38;
    const grd = ctx.createRadialGradient(gx, gy, 0, gx, gy, rad);
    const a = 0.1 + Math.random() * 0.16;
    grd.addColorStop(0, `rgba(36,33,30,${a})`);
    grd.addColorStop(0.5, `rgba(52,48,44,${a * 0.45})`);
    grd.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, w, h);
  }

  for (let i = 0; i < 16; i++) {
    ctx.save();
    ctx.translate(Math.random() * w, Math.random() * h);
    ctx.rotate(Math.random() * Math.PI);
    ctx.fillStyle = `rgba(44,40,36,${0.035 + Math.random() * 0.065})`;
    ctx.beginPath();
    ctx.ellipse(
      0,
      0,
      7 + Math.random() * 16,
      4 + Math.random() * 9,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fill();
    ctx.restore();
  }

  ctx.strokeStyle = "rgba(22,21,20,0.045)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= w; x += 6) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  }

  for (let i = 0; i < 6200; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const roll = Math.random();
    let r: number;
    let g: number;
    let b: number;
    if (roll < 0.42) {
      const v = 34 + Math.random() * 40;
      r = v;
      g = v * 0.97;
      b = v * 0.9;
    } else if (roll < 0.7) {
      r = 40 + Math.random() * 32;
      g = 44 + Math.random() * 28;
      b = 36 + Math.random() * 20;
    } else {
      r = 48 + Math.random() * 26;
      g = 46 + Math.random() * 22;
      b = 42 + Math.random() * 18;
    }
    ctx.fillStyle = `rgb(${r | 0},${g | 0},${b | 0})`;
    ctx.fillRect(x, y, 1, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export type BackroomsMaterials = {
  wall: THREE.MeshStandardMaterial;
  floor: THREE.MeshStandardMaterial;
  /** Lit handset / keypad glow for phones that ring continuously. */
  deskPhoneRinging: THREE.MeshStandardMaterial;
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
  carpet.repeat.set(5.25, 5.25);

  const wall = new THREE.MeshStandardMaterial({
    map: wallpaper,
    roughness: 0.92,
    metalness: 0,
    color: new THREE.Color("#f5eede"),
  });

  const floor = new THREE.MeshStandardMaterial({
    map: carpet,
    roughness: 0.99,
    metalness: 0,
    color: new THREE.Color("#5c554c"),
  });

  const deskPhoneRinging = new THREE.MeshStandardMaterial({
    color: new THREE.Color("#1a1c22"),
    roughness: 0.58,
    metalness: 0.1,
    emissive: new THREE.Color("#e8a838"),
    emissiveIntensity: 0.62,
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
      wall.dispose();
      floor.dispose();
      deskPhoneRinging.dispose();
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
