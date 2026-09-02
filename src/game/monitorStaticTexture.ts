import * as THREE from "three";

/** Bundled CC0 noise (see public/textures/CREDITS.txt). */
export const MONITOR_STATIC_TEXTURE_PATH = `${import.meta.env.BASE_URL}textures/monitor-static-cc0.png`;

function textureToGrayscaleCanvasTexture(
  source: THREE.Texture,
): THREE.CanvasTexture {
  const img = source.image as HTMLImageElement | ImageBitmap | OffscreenCanvas;
  const w = (img as HTMLImageElement).width ?? (img as ImageBitmap).width;
  const h = (img as HTMLImageElement).height ?? (img as ImageBitmap).height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img as CanvasImageSource, 0, 0);
  const id = ctx.getImageData(0, 0, w, h);
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const L =
      0.2126 * (d[i] ?? 0) +
      0.7152 * (d[i + 1] ?? 0) +
      0.0722 * (d[i + 2] ?? 0);
    const g = Math.max(0, Math.min(255, L));
    d[i] = g;
    d[i + 1] = g;
    d[i + 2] = g;
  }
  ctx.putImageData(id, 0, 0);
  source.dispose();
  const out = new THREE.CanvasTexture(canvas);
  out.wrapS = out.wrapT = THREE.RepeatWrapping;
  out.repeat.set(1.35, 1.35);
  out.colorSpace = THREE.SRGBColorSpace;
  out.minFilter = THREE.LinearMipmapLinearFilter;
  out.magFilter = THREE.LinearFilter;
  out.generateMipmaps = true;
  return out;
}

/**
 * Swaps placeholder for bundled CC0 noise (luminance-only for B&W CRT static).
 * On load failure the placeholder stays.
 */
export function loadBundledMonitorStaticTexture(
  deskMonitorStaticScreen: THREE.MeshStandardMaterial,
): void {
  const placeholder = deskMonitorStaticScreen.map;
  const loader = new THREE.TextureLoader();
  loader.load(
    MONITOR_STATIC_TEXTURE_PATH,
    (tex) => {
      const gray = textureToGrayscaleCanvasTexture(tex);
      deskMonitorStaticScreen.map = gray;
      deskMonitorStaticScreen.emissiveMap = gray;
      deskMonitorStaticScreen.needsUpdate = true;
      if (placeholder instanceof THREE.CanvasTexture) {
        placeholder.dispose();
      }
    },
    undefined,
    () => {
      /* keep placeholder */
    },
  );
}
